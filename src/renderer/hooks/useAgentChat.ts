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
  // 执行结果满意度闭环: run_review 卡拍板后原地写 review_decision (仿 decideGate)
  resolveRunReview: (reviewId: string, decision: 'continue' | 'finish' | 'regen') => void
  // 流内技能建议卡: 合成一张 skill_suggest 卡 (易失, history 重放不含);
  // candidates=[] 表示全菜单卡 (Ctrl+J / ✨ / "/" 行内菜单入口)
  injectSkillSuggest: (arg: { text: string; candidates: string[]; attachments?: ChatAttachment[] }) => void
  // skill_suggest 卡拍板: 原地写 suggest_decision (仿 resolveRunReview)
  resolveSkillSuggest: (id: string, decision: 'ran' | 'sent' | 'dismissed', ranSkill?: string) => void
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
      // 技能建议卡保活: WelcomeScreen 首句命中技能时走 ensureSession → setCurrentId →
      // 本 effect 重拉 history 会晚于 injectSkillSuggest 落地, 直接 setMessages(history)
      // 会把刚插的卡冲掉。只保留"未决 + (session_id 为空串=建 session 当口插入 或 属于本
      // session)"的 skill_suggest 卡, 其余按 history 重放 (合成卡本就易失, 不进 history)。
      setMessages((prev) => {
        const keep = prev.filter((m) =>
          m.role === 'skill_suggest' && !m.suggest_decision &&
          (!m.session_id || m.session_id === sessionId),
        )
        return keep.length > 0 ? [...history, ...keep] : history
      })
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
          // 执行结果满意度闭环: 合成 run_review 卡 (易失性 — 只活在本次会话内存,
          // 重开会话 history 重放不含它, 属预期行为)
          setMessages((prev) => {
            // 旧轮未决卡先自动置为收工 (失效置灰), 保证只有最新一张活卡
            const next = prev.map((m) =>
              m.role === 'run_review' && !m.review_decision
                ? { ...m, review_decision: 'finish' as const }
                : m,
            )
            // 评分目标 = 最后一条有正文的 assistant 消息; 没有就不插卡
            let target: ChatMessage | null = null
            for (let i = next.length - 1; i >= 0; i--) {
              if (next[i].role === 'assistant' && next[i].text) { target = next[i]; break }
            }
            if (!target) return next
            next.push({
              id: `review-${target.id}-${next.length}`,
              session_id: event.session_id,
              role: 'run_review',
              review_target_id: target.id,
              text: '',
              created_at: new Date().toISOString(),
            })
            return next
          })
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

  // run_review 卡拍板: 原地写 review_decision (仿 decideGate; 发消息/打分由 ChatLayout 编排)
  const resolveRunReview = useCallback((reviewId: string, decision: 'continue' | 'finish' | 'regen') => {
    setMessages((prev) => prev.map((m) => (
      m.id === reviewId && m.role === 'run_review' ? { ...m, review_decision: decision } : m
    )))
  }, [])

  // 流内技能建议卡 (交互便捷性 Track 第 3 棒): 先把所有未决卡置 dismissed (只留最新活卡),
  // 再 append 新卡。注意: 刚 ensureSession 完时本 hook 的 sessionId 可能还是旧值 (state
  // 未传播), 卡 session_id 容忍空串 — openSession effect 的保活过滤认空串为"本 session"。
  const injectSkillSuggest = useCallback((arg: { text: string; candidates: string[]; attachments?: ChatAttachment[] }) => {
    setMessages((prev) => {
      const next: ChatMessage[] = prev.map((m) =>
        m.role === 'skill_suggest' && !m.suggest_decision
          ? { ...m, suggest_decision: 'dismissed' as const }
          : m,
      )
      next.push({
        id: `suggest-${prev.length}-${arg.text.slice(0, 12) || 'menu'}`,
        session_id: sessionId || '',
        role: 'skill_suggest',
        text: '',
        suggest_text: arg.text,
        suggest_candidates: arg.candidates,
        suggest_attachments: arg.attachments,
        created_at: new Date().toISOString(),
      })
      return next
    })
  }, [sessionId])

  // skill_suggest 卡拍板: 原地 patch (仿 resolveRunReview; 发送/draft 编排在 ChatLayout)
  const resolveSkillSuggest = useCallback((id: string, decision: 'ran' | 'sent' | 'dismissed', ranSkill?: string) => {
    setMessages((prev) => prev.map((m) => (
      m.id === id && m.role === 'skill_suggest'
        ? { ...m, suggest_decision: decision, suggest_ran_skill: ranSkill }
        : m
    )))
  }, [])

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
    resolveRunReview,
    injectSkillSuggest,
    resolveSkillSuggest,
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
