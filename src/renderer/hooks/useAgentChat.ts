import { useEffect, useRef, useState, useCallback } from 'react'
import type {
  ChatMessage, SessionState, ChatAttachment,
  RendererPushEvent,
} from '@shared/types'

/**
 * 4 状态机 (切片 3):
 * - idle: 没在跑, 输入框可发
 * - thinking: send_prompt 触发, 等 Claude 返第一个 chunk (LLM 推理中)
 * - tool_running: 收到含 tool_use 的 assistant chunk → 直到收到 tool_result
 * - waiting_gate: human_gate_new 来了, 等老板批
 * - done: 收到 task_done, 1s 后自动回 idle (给老板看个 ✓ 反馈)
 *
 * 推导规则在 useAgentChat 内部, 不暴露给上层手设.
 */
export type AgentStatus = 'idle' | 'thinking' | 'tool_running' | 'waiting_gate' | 'done'

/** 当前在跑的 tool 名 (用于状态条/pulse 提示) */
export interface ActiveToolHint {
  tool_use_id: string
  tool_name: string
}

interface UseAgentChatOptions {
  onTaskDone?: (sessionId: string, durationMs: number) => void
  onGateNew?: (gate: { short_id: string; tool_name: string; summary: string }) => void
}

/** session 累计统计 (跨多轮 task) */
export interface SessionStats {
  totalCostUsd: number
  totalTokensIn: number
  totalTokensOut: number
  totalDurationMs: number
  totalTurns: number
  toolCallCount: number
}

interface UseAgentChatResult {
  session: SessionState | null
  messages: ChatMessage[]
  running: boolean
  status: AgentStatus
  activeTool: ActiveToolHint | null
  stats: SessionStats
  error: string | null
  sendPrompt: (sessionId: string, prompt: string, attachments?: ChatAttachment[]) => void
  cancel: () => void
  decideGate: (shortId: string, decision: 'approved' | 'rejected', note?: string) => void
  setRunning: (v: boolean) => void
}

const EMPTY_STATS: SessionStats = {
  totalCostUsd: 0,
  totalTokensIn: 0,
  totalTokensOut: 0,
  totalDurationMs: 0,
  totalTurns: 0,
  toolCallCount: 0,
}

export function useAgentChat(
  sessionId: string | null,
  options: UseAgentChatOptions = {},
): UseAgentChatResult {
  const [session, setSession] = useState<SessionState | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState<AgentStatus>('idle')
  const [activeTool, setActiveTool] = useState<ActiveToolHint | null>(null)
  const [stats, setStats] = useState<SessionStats>(EMPTY_STATS)
  const [error, setError] = useState<string | null>(null)
  const optionsRef = useRef(options)
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => { optionsRef.current = options }, [options])

  // session 切换时重置全部 state
  useEffect(() => {
    if (doneTimerRef.current) {
      clearTimeout(doneTimerRef.current)
      doneTimerRef.current = null
    }
    if (!sessionId) {
      setSession(null)
      setMessages([])
      setStatus('idle')
      setActiveTool(null)
      setStats(EMPTY_STATS)
      return
    }
    let cancelled = false
    window.api.openSession(sessionId).then(({ session: s, history }) => {
      if (cancelled) return
      setSession(s)
      setMessages(history)
      setStatus('idle')
      setActiveTool(null)
      // 历史 tool_call 计数 (累计统计的一部分)
      const histToolCalls = history.filter((m) => m.role === 'tool_call').length
      setStats({ ...EMPTY_STATS, toolCallCount: histToolCalls })
    }).catch((e: Error) => setError(e.message))
    return () => { cancelled = true }
  }, [sessionId])

  useEffect(() => {
    const off = window.api.onPush((event: RendererPushEvent) => {
      if (event.kind === 'chunk') {
        if (event.session_id !== sessionId) return
        setMessages((prev) => mergeMessage(prev, event.message))
        // 状态机推导
        const m = event.message
        if (m.role === 'tool_call') {
          setStatus('tool_running')
          setActiveTool({
            tool_use_id: m.tool_use_id || '',
            tool_name: m.tool_name || '',
          })
          setStats((s) => ({ ...s, toolCallCount: s.toolCallCount + 1 }))
        } else if (m.role === 'tool_result') {
          setActiveTool(null)
          // tool 跑完回到 thinking (Claude 还要消化结果)
          setStatus('thinking')
        } else if (m.role === 'assistant') {
          // 纯文本 chunk → thinking 继续 (流式), 不切 tool_running
          if (status !== 'tool_running') setStatus('thinking')
        }
      } else if (event.kind === 'task_done') {
        if (event.session_id === sessionId) {
          setRunning(false)
          setStatus('done')
          setActiveTool(null)
          setStats((s) => ({
            ...s,
            totalCostUsd: s.totalCostUsd + (event.total_cost_usd || 0),
            totalTokensIn: s.totalTokensIn + (event.tokens?.input || 0),
            totalTokensOut: s.totalTokensOut + (event.tokens?.output || 0),
            totalDurationMs: s.totalDurationMs + (event.duration_ms || 0),
            totalTurns: s.totalTurns + 1,
          }))
          // 1s 后回 idle (留时间老板看 done pulse)
          if (doneTimerRef.current) clearTimeout(doneTimerRef.current)
          doneTimerRef.current = setTimeout(() => {
            setStatus('idle')
            doneTimerRef.current = null
          }, 1000)
        }
        optionsRef.current.onTaskDone?.(event.session_id, event.duration_ms)
      } else if (event.kind === 'human_gate_new') {
        const gateMsg: ChatMessage = {
          id: `gate-${event.gate.short_id}`,
          session_id: event.session_id,
          role: 'human_gate',
          gate_short_id: event.gate.short_id,
          gate_summary: event.gate.summary,
          gate_decision: 'pending',
          created_at: new Date().toISOString(),
        }
        if (!event.session_id || event.session_id === sessionId) {
          setMessages((prev) => [...prev, gateMsg])
          setStatus('waiting_gate')
        }
        optionsRef.current.onGateNew?.(event.gate)
      } else if (event.kind === 'error') {
        setError(event.error + (event.detail ? `: ${event.detail}` : ''))
        setRunning(false)
        setStatus('idle')
        setActiveTool(null)
      }
    })
    return off
  }, [sessionId, status])

  const sendPrompt = useCallback((sid: string, prompt: string, attachments?: ChatAttachment[]) => {
    setRunning(true)
    setStatus('thinking')
    setError(null)
    if (doneTimerRef.current) {
      clearTimeout(doneTimerRef.current)
      doneTimerRef.current = null
    }
    setMessages((prev) => [
      ...prev,
      {
        id: `local-${crypto.randomUUID()}`,
        session_id: sid,
        role: 'user',
        text: prompt,
        attachments,
        created_at: new Date().toISOString(),
      },
    ])
    window.api.sendPrompt({ session_id: sid, prompt, attachments }).catch((e: Error) => {
      setError(e.message)
      setRunning(false)
      setStatus('idle')
    })
  }, [])

  const cancel = useCallback(() => {
    if (!sessionId) return
    window.api.cancel(sessionId).catch(() => undefined)
    setRunning(false)
    setStatus('idle')
    setActiveTool(null)
  }, [sessionId])

  const decideGate = useCallback((shortId: string, decision: 'approved' | 'rejected', note?: string) => {
    window.api.decideGate({ short_id: shortId, decision, note }).catch((e: Error) => setError(e.message))
    setMessages((prev) => prev.map((m) => (m.gate_short_id === shortId ? { ...m, gate_decision: decision } : m)))
    // gate 决了之后状态走回 thinking (claude 会继续跑)
    if (status === 'waiting_gate') setStatus('thinking')
  }, [status])

  return {
    session,
    messages,
    running,
    status,
    activeTool,
    stats,
    error,
    sendPrompt,
    cancel,
    decideGate,
    setRunning,
  }
}

function mergeMessage(prev: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  if (incoming.role === 'tool_result' && incoming.tool_use_id) {
    const callIdx = prev.findIndex((m) => m.role === 'tool_call' && m.tool_use_id === incoming.tool_use_id)
    if (callIdx >= 0) {
      const next = [...prev]
      next[callIdx] = { ...next[callIdx], tool_status: incoming.is_error ? 'error' : 'completed' }
      return [...next, incoming]
    }
    // 配不到 tool_call (chunk 丢/乱序) — 仍追加, 但 is_error 的孤儿结果没 chip 可翻红会"隐身",
    // 落一条 warn 便于排查 (历史侧 history-reader 同样兜不住, 行为一致)。
    if (incoming.is_error) {
      // eslint-disable-next-line no-console
      console.warn('[mergeMessage] is_error 的 tool_result 找不到配对 tool_call:', incoming.tool_use_id)
    }
  }
  return [...prev, incoming]
}
