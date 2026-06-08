// src/main/client-logger.ts
//
// 客户端事件日志 (Bug 记忆库 phase A+, 2026-05-28):
// 统一往 KE 推 client_logs, 给老板"反查最近 30s 在干啥才出 bug"用.
//
// 设计:
// - in-memory buffer 攒到 20 条或者 5s 一推 (批量减压)
// - KE 不可达就丢弃 (本地自用 app, 不持久化重试避免膨胀)
// - 应用退出前 flush 一次 (beforeExit)
// - 启动期 main.ts 推一条 'startup' 事件
//
// 覆盖事件类型:
// - ipc_call      所有 ipcMain.handle 经 wrapHandler 自动落库
// - ke_fetch      预留 (现在 decideGate 等可加, 但 wrapHandler 已包了 IPC 层够用)
// - claude_spawn  claude-runner spawn / exit
// - claude_stderr claude-runner stderr 抓的每个 chunk
// - electron_error uncaughtException / unhandledRejection
// - electron_crash 预留 (renderer crashed 事件)
// - startup       app.whenReady 触发

import { getSettings } from './settings-store'

export type ClientEventType =
  | 'ipc_call'
  | 'ke_fetch'
  | 'claude_spawn'
  | 'claude_stderr'
  | 'electron_error'
  | 'electron_crash'
  | 'startup'
  | 'stream_chunk_parse_error'  // 2026-06-09 流式 chunk 解析失败(已跳过保护)——远程可查哪个 chunk 崩

export type ClientEventSeverity = 'debug' | 'info' | 'warn' | 'error' | 'critical'

export interface ClientEvent {
  client: string             // 'desktop'
  event_type: ClientEventType
  severity: ClientEventSeverity
  channel?: string
  payload?: unknown
  result?: unknown
  duration_ms?: number
  stack_trace?: string
  session_id?: string
}

const buffer: ClientEvent[] = []
const FLUSH_BATCH = 20
const FLUSH_INTERVAL_MS = 5000
let flushTimer: NodeJS.Timeout | null = null

/**
 * 推一条日志事件. 攒满 FLUSH_BATCH 立刻推, 否则 5s 自动 flush.
 * 非异步: 不阻塞调用方, 失败丢弃不抛错.
 */
export function logClientEvent(event: ClientEvent): void {
  // 防 buffer 无限膨胀 (KE 长时间不可达时):
  // 超 200 条强行丢最老的, 保留最近的
  if (buffer.length > 200) {
    buffer.splice(0, buffer.length - 100)
  }
  buffer.push(event)
  if (buffer.length >= FLUSH_BATCH) {
    void flush()
  } else if (!flushTimer) {
    flushTimer = setTimeout(() => { void flush() }, FLUSH_INTERVAL_MS)
  }
}

/**
 * 同步取走 buffer 并 fire-and-forget POST KE.
 * KE 不可达 / 任何错误都 swallow, 本地 app 不重试.
 */
async function flush(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (buffer.length === 0) return
  const events = buffer.splice(0, buffer.length)
  // 拿 KE URL: getSettings 可能在初始化前调到, 兜底 localhost:8002
  let keUrl = 'http://localhost:8002'
  try {
    keUrl = getSettings().omniKeUrl || keUrl
  } catch { /* swallow */ }
  try {
    await fetch(`${keUrl}/api/v1/mcp/client-logs/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events }),
    })
  } catch {
    // KE 不可达就丢, 本地 app 不重试 (避免老板看到一堆 retry log)
  }
}

/**
 * 应用退出前 flush 一次. main.ts 启动期调一次注册.
 */
export function attachFlushOnExit(): void {
  process.on('beforeExit', () => { void flush() })
}
