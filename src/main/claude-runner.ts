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
   * 主大脑模型/effort (2026-06-12): 显式传值 > settings(claudeModel/claudeEffort) > 不传
   * (= 默认, 跟随订阅/终端 /model 设置)。claude --help 实查: --model <model> 收别名
   * (fable/opus/sonnet) 或全名 (claude-fable-5); --effort <level> 收 low/medium/high/xhigh/max。
   */
  model?: string
  effort?: string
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

// 高频踩坑的工具路由, 直注 system prompt 最前 (CLAUDE.md 26k 那条规则常被淹没 / headless 不一定加载)。
// 2026-06-09 实测: 老板「诊断 X 这个包」被错路由到 diagnose(诊断官) 而非 diagnose_audience_pack。
// 工具已暴露(doctor live 78)、diagnose 文档也警告过, 但 LLM 仍选错 → 把硬规则提到 system prompt 顶。
const ROUTING_DIRECTIVE = [
  '【工具路由·硬规则·最高优先级】',
  '- 用户说「诊断/看看 X 这个包 / 人群包 / 候选包 / 适不适合投 / 提纯 / 圈的人」, 或带了人群画像 CSV 附件',
  '  → 必须调 mcp__omni__diagnose_audience_pack(人群包投前诊断); 禁止调 mcp__omni__diagnose。',
  '  (上传的若是 地域寻味人/行业A4 直接用内置 candidate=diyu_xunwei / baseline_a4)。',
  '- mcp__omni__diagnose(诊断官) 只用于「最近反馈/本周改进/趋势异动」, 话里没“包”时才用。',
].join('\n')

export function buildSpawnArgs(opts: SpawnOptions): string[] {
  // prompt 不走 argv：命令行有长度上限（Windows cmd.exe ~8191）+ shell 不转义，
  // 长输入 / 带空格 / 含 & | < > % " 换行 等会被截断或破坏命令。改由 startClaudeRunner
  // 写进 stdin —— claude -p 默认 --input-format text 从 stdin 读 prompt，无长度上限、无转义问题。
  const args = [
    '-p',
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
  // 烧钱护栏：显式值 > OMNI_CLAUDE_MAX_TURNS env > 默认 100；设 0 = 关闭
  const envMaxTurns = parseInt(process.env.OMNI_CLAUDE_MAX_TURNS || '', 10)
  const maxTurns = opts.maxTurns ?? (Number.isFinite(envMaxTurns) ? envMaxTurns : 100)
  if (maxTurns > 0) {
    args.push('--max-turns', String(maxTurns))
  }
  // 主大脑模型/effort：显式 opts > settings > 不传 (跟随订阅默认)。所有 spawn 入口
  // (IPC send_prompt / http-server 远程 / resume-scheduler) 都经这里, 统一吃 settings。
  let model = opts.model
  let effort = opts.effort
  if (model === undefined || effort === undefined) {
    try {
      const s = getSettings()
      if (model === undefined) model = s.claudeModel || undefined
      if (effort === undefined) effort = s.claudeEffort || undefined
    } catch { /* settings 不可达 (单测无 electron) 就不传 — 跟随默认 */ }
  }
  if (model) args.push('--model', model)
  if (effort) args.push('--effort', effort)
  // 路由硬规则(常驻) + Bug 记忆库未修 bug 摘要(动态) 一起塞 --append-system-prompt 让 Claude 守规则+避坑
  const appendParts = [ROUTING_DIRECTIVE, opts.appendSystemPrompt].filter(
    (s): s is string => !!s && s.length > 0,
  )
  if (appendParts.length > 0) {
    args.push('--append-system-prompt', appendParts.join('\n\n'))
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

  // 思考预算: headless `claude -p` 默认 thinking budget=0 → 不吐 thinking 块 → 客户端"执行过程"
  // 时间线看不到思考过程 (2026-06-09 实测: 设 MAX_THINKING_TOKENS 后 stream 才含 thinking 块)。
  // 用户已显式设 env 则尊重不覆盖; 否则按设置值 (>0 开启) 注入。
  const spawnEnv: NodeJS.ProcessEnv = { ...process.env }
  if (!spawnEnv.MAX_THINKING_TOKENS) {
    let budget = 0  // 默认关: headless thinking 明文为空(加密), 开了也看不到, 白花 token
    try {
      const v = getSettings().thinkingBudgetTokens
      if (typeof v === 'number') budget = v
    } catch { /* settings 不可达就用默认 */ }
    if (budget > 0) spawnEnv.MAX_THINKING_TOKENS = String(budget)
  }

  const proc = spawn(claudeCmd, args, {
    cwd: opts.cwd || process.cwd(),
    env: spawnEnv,
    // prompt 走 stdin（不再塞 argv）：claude -p 默认从 stdin 读 prompt（--input-format text），
    // 无命令行长度上限、无 shell 转义问题（修「长/带空格/特殊字符的输入被截断或破坏」）。
    // spawn 后立即写入 prompt 再 end —— 之前改 'ignore' 是因为 'pipe' 却从不写入 → claude 见空
    // stdin 又非 TTY 立刻退出；现在写满即读，问题消除。
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: isWindows,
  })

  ;(emitter as unknown as { proc: ChildProcess }).proc = proc

  // 把完整 prompt 写进 stdin 后关闭（必须写，否则空 stdin 会让 claude 退出）。UTF-8 直写、长度无上限。
  try {
    proc.stdin?.write(opts.prompt, 'utf8')
    proc.stdin?.end()
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[claude-runner] write prompt to stdin failed:', (e as Error).message)
  }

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
