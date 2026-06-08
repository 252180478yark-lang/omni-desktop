import { EventEmitter } from 'node:events'
import { cleanupTempMcpConfig } from './mcp-config'
import { startClaudeRunner, type ClaudeRunner, type SpawnOptions, fetchBugInjectSummary } from './claude-runner'

export interface ActiveSession {
  id: string
  claudeSessionId: string | null
  mcpConfigPath: string
  // 跨项目 cwd: claude.cmd 在哪个目录跑; null = 回退到 process.cwd()
  projectDir: string | null
  runner: ClaudeRunner | null
  lastActiveAt: number
  ttlTimer: ReturnType<typeof setTimeout> | null
}

export interface ManagerOptions {
  maxActive: number
  ttlMs: number
}

/**
 * Events:
 *   'session_closed' - (sessionId: string, reason: 'lru' | 'ttl' | 'manual')
 */
export class SessionManager extends EventEmitter {
  private sessions = new Map<string, ActiveSession>()
  private _tick = 0

  constructor(private opts: ManagerOptions) {
    super()
  }

  private now(): number {
    // Use Date.now() as base but always increment tick to ensure strict ordering
    // even when fake timers freeze Date.now() (vitest vi.useFakeTimers).
    return Date.now() * 1000 + (this._tick++)
  }

  open(id: string, spawn: { mcpConfigPath: string; projectDir?: string | null }): ActiveSession {
    if (this.sessions.has(id)) {
      this.touch(id)
      return this.sessions.get(id)!
    }
    while (this.sessions.size >= this.opts.maxActive) {
      const oldest = this.findOldest()
      if (!oldest) break
      this.close(oldest, 'lru')
    }
    const sess: ActiveSession = {
      id,
      claudeSessionId: null,
      mcpConfigPath: spawn.mcpConfigPath,
      projectDir: spawn.projectDir ?? null,
      runner: null,
      lastActiveAt: this.now(),
      ttlTimer: null,
    }
    this.sessions.set(id, sess)
    this.resetTtl(sess)
    return sess
  }

  /**
   * Bug 记忆库 phase A+ (2026-05-28): spawn 改 async, spawn 前拉一次 KE 未修 bug 摘要
   * 塞 --append-system-prompt 让 Claude 主动避坑. 摘要 60s 缓存于 claude-runner 模块,
   * 高频对话不会反复打 KE. KE 不可达时返空串静默 skip inject.
   */
  async spawn(id: string, prompt: string, allowedTools?: string[]): Promise<ClaudeRunner> {
    const sess = this.sessions.get(id)
    if (!sess) throw new Error(`session ${id} not opened`)
    if (sess.runner && !sess.runner.proc.killed) {
      sess.runner.cancel()
    }
    // Bug 记忆库: 先拉未修 bug 摘要 (有缓存几乎零 latency)
    const appendSystemPrompt = await fetchBugInjectSummary()
    const opts: SpawnOptions = {
      prompt,
      mcpConfigPath: sess.mcpConfigPath,
      resumeSessionId: sess.claudeSessionId || undefined,
      allowedTools,
      cwd: sess.projectDir || undefined,
      appendSystemPrompt: appendSystemPrompt || undefined,
    }
    const runner = startClaudeRunner(opts)
    sess.runner = runner
    sess.lastActiveAt = this.now()
    this.resetTtl(sess)
    runner.on('chunk', (chunk: { type: string; session_id?: string }) => {
      // 抓真实 claude session_id: 从**第一个带 session_id 的 chunk**抓 (不限 type==='system')。
      // 2026-06-09 实测踩坑: 新版 CLI (2.1.168) 不一定先吐 type==='system' 的 init / 字段位置变,
      // 只认 'system' 会漏抓 → claude_session_id 永远停在 IPC_CREATE_SESSION 的 placeholder →
      // 跟真实 transcript 文件名 (= stream 的 session_id, 已验证相等) 对不上 → 重开会话读空白。
      if (chunk.session_id && !sess.claudeSessionId) {
        sess.claudeSessionId = chunk.session_id
        // 把真 session_id 抛给 ipc-handler 的 streamRunnerToAll 回写 db, 否则下次
        // IPC_OPEN_SESSION 还是吃 db 里那个 placeholder UUID
        runner.emit('claude_session_id_resolved', chunk.session_id)
      }
    })
    runner.on('exit', () => {
      sess.runner = null
    })
    return runner
  }

  touch(id: string): void {
    const sess = this.sessions.get(id)
    if (!sess) return
    sess.lastActiveAt = this.now()
    this.resetTtl(sess)
  }

  close(id: string, reason: 'lru' | 'ttl' | 'manual' = 'manual'): void {
    const sess = this.sessions.get(id)
    if (!sess) return
    if (sess.ttlTimer) clearTimeout(sess.ttlTimer)
    if (sess.runner && !sess.runner.proc.killed) sess.runner.cancel()
    cleanupTempMcpConfig(id).catch(() => undefined)
    this.sessions.delete(id)
    this.emit('session_closed', id, reason)
  }

  has(id: string): boolean {
    return this.sessions.has(id)
  }

  activeCount(): number {
    return this.sessions.size
  }

  get(id: string): ActiveSession | undefined {
    return this.sessions.get(id)
  }

  private findOldest(): string | null {
    let oldestId: string | null = null
    let oldestTime = Infinity
    for (const [id, s] of this.sessions) {
      if (s.lastActiveAt < oldestTime) {
        oldestTime = s.lastActiveAt
        oldestId = id
      }
    }
    return oldestId
  }

  private resetTtl(sess: ActiveSession): void {
    if (sess.ttlTimer) clearTimeout(sess.ttlTimer)
    sess.ttlTimer = setTimeout(() => {
      this.close(sess.id, 'ttl')
    }, this.opts.ttlMs)
  }
}

// 单例
let _instance: SessionManager | null = null
export function getSessionManager(): SessionManager {
  if (!_instance) {
    _instance = new SessionManager({
      maxActive: 3,
      ttlMs: 30 * 60 * 1000,
    })
  }
  return _instance
}
