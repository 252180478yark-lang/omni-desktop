import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import type { Readable } from 'node:stream'
import path from 'node:path'
import type { ClaudeStreamChunk } from '@shared/types'
import { ensureTempMcpConfigSync } from './mcp-config'
import { logClientEvent } from './client-logger'
import { getSettings } from './settings-store'

export interface SpawnOptions {
  prompt: string
  mcpConfigPath: string
  resumeSessionId?: string
  cwd?: string
  allowedTools?: string[]
  disallowedTools?: string[]
  maxTurns?: number
  /**
   * Bug 记忆库 phase A+ (2026-05-28): 拉 KE 未修 bug 摘要塞 --append-system-prompt
   * 让 Claude 主动避坑. 由调用方 (session-manager / orch) 在 spawn 前自己 fetch
   * 再传进来; runner 本身不发 HTTP 请求 (保持单职责).
   */
  appendSystemPrompt?: string
}

/**
 * Bug 记忆库 phase A+: 拉 KE 未修 bug 摘要供 spawn 前 --append-system-prompt 注入.
 *
 * KE endpoint 设计: GET /api/v1/mcp/bugs/inject-summary 返 { summary: '...' }
 * 内部应该: 拉 unfixed bugs (last_seen 倒序 limit ~10) → 渲染为简短列表
 * (title / symptom / root_cause / fix_recipe) 让 Claude system context 加载.
 *
 * 失败 / KE 不可达返空串, 不抛错 (spawn 不能因为 KE 挂了拒 start).
 * 60s in-memory 缓存, 避免每次 spawn 都打 KE (高频对话场景).
 */
const BUG_SUMMARY_CACHE_TTL_MS = 60_000
let _bugSummaryCache: { ts: number; summary: string } | null = null

export async function fetchBugInjectSummary(): Promise<string> {
  const now = Date.now()
  if (_bugSummaryCache && now - _bugSummaryCache.ts < BUG_SUMMARY_CACHE_TTL_MS) {
    return _bugSummaryCache.summary
  }
  let keUrl = 'http://localhost:8002'
  try {
    keUrl = getSettings().omniKeUrl || keUrl
  } catch { /* swallow */ }
  try {
    const r = await fetch(`${keUrl}/api/v1/mcp/bugs/inject-summary`)
    if (!r.ok) {
      _bugSummaryCache = { ts: now, summary: '' }
      return ''
    }
    const data = await r.json().catch(() => ({} as { summary?: string }))
    const summary = typeof (data as { summary?: unknown }).summary === 'string'
      ? (data as { summary: string }).summary
      : ''
    _bugSummaryCache = { ts: now, summary }
    return summary
  } catch {
    // KE 不可达就跳过 inject — spawn 不能挂
    _bugSummaryCache = { ts: now, summary: '' }
    return ''
  }
}

/**
 * W7 切片 3: claude code CLI 撞 Max 5h usage limit 时 stderr 输出类似
 * "Claude AI usage limit reached. Please try again at 3:00 PM" 的 message;
 * 抓取里面的"几点继续"提示给老板手机弹窗+定时按钮.
 * 没解析到具体时间时 retry_at_hint = null (老板手动选时间).
 */
export interface UsageLimitInfo {
  retry_at_hint: string | null
  excerpt: string
}

const USAGE_LIMIT_RE = /Claude\s+AI\s+usage\s+limit\s+reached.*?(?:try\s+again\s+at\s+)?([\d:]+\s*[APap][Mm]?)?/i

export function buildSpawnArgs(opts: SpawnOptions): string[] {
  const args = [
    '-p', opts.prompt,
    '--output-format', 'stream-json',
    '--verbose',
    '--mcp-config', opts.mcpConfigPath,
  ]
  if (opts.resumeSessionId) {
    args.push('--resume', opts.resumeSessionId)
  }
  if (opts.allowedTools && opts.allowedTools.length > 0) {
    args.push('--allowedTools', opts.allowedTools.join(','))
  }
  if (opts.disallowedTools && opts.disallowedTools.length > 0) {
    args.push('--disallowedTools', opts.disallowedTools.join(','))
  }
  if (opts.maxTurns && opts.maxTurns > 0) {
    args.push('--max-turns', String(opts.maxTurns))
  }
  // Bug 记忆库 phase A+: 把未修 bug 摘要塞进 system prompt 让 Claude 主动避坑
  if (opts.appendSystemPrompt && opts.appendSystemPrompt.length > 0) {
    args.push('--append-system-prompt', opts.appendSystemPrompt)
  }
  return args
}

export async function* parseStreamChunks(stream: Readable): AsyncGenerator<ClaudeStreamChunk> {
  let buffer = ''
  for await (const data of stream) {
    buffer += typeof data === 'string' ? data : (data as Buffer).toString('utf8')
    let nlIdx: number
    while ((nlIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nlIdx).trim()
      buffer = buffer.slice(nlIdx + 1)
      if (!line) continue
      try {
        yield JSON.parse(line)
      } catch (_err) {
        // eslint-disable-next-line no-console
        console.error('[claude-runner] bad json line:', line.slice(0, 200))
      }
    }
  }
  // flush remaining buffer (no trailing newline)
  if (buffer.trim()) {
    try {
      yield JSON.parse(buffer.trim())
    } catch {
      /* swallow */
    }
  }
}

export interface ClaudeRunner extends EventEmitter {
  readonly proc: ChildProcess
  cancel(): void
}

export function startClaudeRunner(opts: SpawnOptions): ClaudeRunner {
  // spawn 前防御性 ensure mcp-config 文件存在 (被 cleanup race / claude.exe 自身
  // 清理 .tmp 等情况都接得住). path 形如 ~/.claude/.tmp/mcp-<sessionId>.json,
  // 反解 sessionId 重写; path 不是这格式 (单元测试自定义 path) 时跳过.
  const m = path.basename(opts.mcpConfigPath).match(/^mcp-(.+)\.json$/i)
  if (m) {
    try { ensureTempMcpConfigSync(m[1]) } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[claude-runner] ensureTempMcpConfigSync failed:', (e as Error).message)
    }
  }

  const args = buildSpawnArgs(opts)
  const emitter = new EventEmitter() as ClaudeRunner

  const isWindows = process.platform === 'win32'
  // CLAUDE_CLI_PATH env 优先 (main.ts 启动期 detect 后写入); 老板 native installer
  // 装的是 .local\bin\claude.exe 而非 .cmd, 直接 'claude.cmd' shell 解析会 fail
  const claudeCmd =
    process.env.CLAUDE_CLI_PATH && process.env.CLAUDE_CLI_PATH.trim().length > 0
      ? process.env.CLAUDE_CLI_PATH
      : isWindows
        ? 'claude.cmd'
        : 'claude'

  const proc = spawn(claudeCmd, args, {
    cwd: opts.cwd || process.cwd(),
    env: { ...process.env },
    // stdin 用 'ignore' 不给 pipe — claude.exe 用 -p argv 传 prompt 不需要 stdin;
    // 之前 'pipe' 模式 Electron main process spawn 时 claude 看 stdin 不是 TTY 又没数据
    // 立刻退出 (task_done duration_ms=0 没 chunk), 改成 'ignore' 让 claude 不 try read stdin
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWindows,
  })

  ;(emitter as unknown as { proc: ChildProcess }).proc = proc

  // Bug 记忆库 phase A+: spawn 成功落一条 spawn_started
  logClientEvent({
    client: 'desktop',
    event_type: 'claude_spawn',
    severity: 'info',
    channel: 'spawn_started',
    payload: {
      pid: proc.pid,
      resume: !!opts.resumeSessionId,
      with_bug_inject: !!(opts.appendSystemPrompt && opts.appendSystemPrompt.length > 0),
      bug_summary_chars: opts.appendSystemPrompt?.length || 0,
      cwd: opts.cwd || null,
    },
  })

  ;(async () => {
    try {
      for await (const chunk of parseStreamChunks(proc.stdout)) {
        emitter.emit('chunk', chunk)
      }
    } catch (err) {
      emitter.emit('error', err as Error)
    }
  })()

  proc.stderr.on('data', (d: Buffer) => {
    const text = d.toString('utf8')
    emitter.emit('stderr', text)
    // Bug 记忆库 phase A+: 每段 stderr 都落库 (truncate 2000 字防 buffer 膨胀);
    // 反查 "出 bug 前 30s claude 在 stderr 写啥" 用
    logClientEvent({
      client: 'desktop',
      event_type: 'claude_stderr',
      severity: 'warn',
      channel: 'spawn',
      payload: { chunk: text.slice(0, 2000) },
    })
    const m = USAGE_LIMIT_RE.exec(text)
    if (m) {
      const info: UsageLimitInfo = {
        retry_at_hint: m[1] || null,
        excerpt: text.slice(0, 500),
      }
      emitter.emit('usage_limit', info)
    }
  })
  proc.on('exit', (code: number | null) => {
    emitter.emit('exit', code)
    // Bug 记忆库 phase A+: exit code 落库 (≠0 标 error 方便筛)
    logClientEvent({
      client: 'desktop',
      event_type: 'claude_spawn',
      severity: code === 0 || code === null ? 'info' : 'error',
      channel: 'spawn_exit',
      result: { exit_code: code },
    })
  })
  proc.on('error', (err: Error) => {
    emitter.emit('error', err)
    logClientEvent({
      client: 'desktop',
      event_type: 'claude_spawn',
      severity: 'error',
      channel: 'spawn_error',
      result: { error: err?.message },
      stack_trace: err?.stack,
    })
  })

  emitter.cancel = () => {
    try {
      proc.kill('SIGTERM')
      setTimeout(() => {
        if (!proc.killed) proc.kill('SIGKILL')
      }, 2000)
    } catch {
      /* swallow */
    }
  }

  return emitter
}
