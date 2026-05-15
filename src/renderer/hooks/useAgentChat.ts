import { useEffect, useRef, useState, useCallback } from 'react'
import type {
  ChatMessage, SessionState, ChatAttachment,
  RendererPushEvent,
} from '@shared/types'

interface UseAgentChatOptions {
  onTaskDone?: (sessionId: string, durationMs: number) => void
  onGateNew?: (gate: { short_id: string; tool_name: string; summary: string }) => void
}

interface UseAgentChatResult {
  session: SessionState | null
  messages: ChatMessage[]
  running: boolean
  error: string | null
  sendPrompt: (prompt: string, attachments?: ChatAttachment[]) => void
  cancel: () => void
  decideGate: (shortId: string, decision: 'approved' | 'rejected', note?: string) => void
}

export function useAgentChat(
  sessionId: string | null,
  options: UseAgentChatOptions = {},
): UseAgentChatResult {
  const [session, setSession] = useState<SessionState | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const optionsRef = useRef(options)

  useEffect(() => { optionsRef.current = options }, [options])

  useEffect(() => {
    if (!sessionId) {
      setSession(null)
      setMessages([])
      return
    }
    let cancelled = false
    window.api.openSession(sessionId).then(({ session: s, history }) => {
      if (cancelled) return
      setSession(s)
      setMessages(history)
    }).catch((e: Error) => setError(e.message))
    return () => { cancelled = true }
  }, [sessionId])

  useEffect(() => {
    const off = window.api.onPush((event: RendererPushEvent) => {
      if (event.kind === 'chunk') {
        if (event.session_id !== sessionId) return
        setMessages((prev) => mergeMessage(prev, event.message))
      } else if (event.kind === 'task_done') {
        if (event.session_id === sessionId) setRunning(false)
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
        }
        optionsRef.current.onGateNew?.(event.gate)
      } else if (event.kind === 'error') {
        setError(event.error + (event.detail ? `: ${event.detail}` : ''))
        setRunning(false)
      }
    })
    return off
  }, [sessionId])

  const sendPrompt = useCallback((prompt: string, attachments?: ChatAttachment[]) => {
    if (!sessionId) return
    setRunning(true)
    setError(null)
    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        session_id: sessionId,
        role: 'user',
        text: prompt,
        attachments,
        created_at: new Date().toISOString(),
      },
    ])
    window.api.sendPrompt({ session_id: sessionId, prompt, attachments }).catch((e: Error) => {
      setError(e.message)
      setRunning(false)
    })
  }, [sessionId])

  const cancel = useCallback(() => {
    if (!sessionId) return
    window.api.cancel(sessionId).catch(() => undefined)
    setRunning(false)
  }, [sessionId])

  const decideGate = useCallback((shortId: string, decision: 'approved' | 'rejected', note?: string) => {
    window.api.decideGate({ short_id: shortId, decision, note }).catch((e: Error) => setError(e.message))
    setMessages((prev) => prev.map((m) => (m.gate_short_id === shortId ? { ...m, gate_decision: decision } : m)))
  }, [])

  return { session, messages, running, error, sendPrompt, cancel, decideGate }
}

function mergeMessage(prev: ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  if (incoming.role === 'tool_result' && incoming.tool_use_id) {
    const callIdx = prev.findIndex((m) => m.role === 'tool_call' && m.tool_use_id === incoming.tool_use_id)
    if (callIdx >= 0) {
      const next = [...prev]
      next[callIdx] = { ...next[callIdx], tool_status: 'completed' }
      return [...next, incoming]
    }
  }
  return [...prev, incoming]
}
