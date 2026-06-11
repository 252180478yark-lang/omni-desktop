import { useEffect, useMemo, useRef } from 'react'
import { Loader2, Wrench } from 'lucide-react'
import type { ChatMessage } from '@shared/types'
import type { ActiveToolHint, AgentStatus } from '@/hooks/useAgentChat'
import { MessageBubble } from './MessageBubble'
import { ToolResultCard } from './ToolResultCard'
import { HumanGateCard } from './HumanGateCard'
import { RunReviewCard } from './RunReviewCard'
import { SkillSuggestCard } from './SkillSuggestCard'
import { ThinkingBlock } from './ThinkingBlock'
import { ExecutionTimeline } from './ExecutionTimeline'
import { cn } from '@/lib/cn'

/** 过程消息：思考 / 工具调用 / 工具返回 — 收拢进"执行过程"时间线 */
function isProcessMessage(m: ChatMessage): boolean {
  return (m.role === 'system' && !!m.text) || m.role === 'tool_call' || m.role === 'tool_result'
}

type RenderItem =
  | { kind: 'msg'; m: ChatMessage }
  | { kind: 'timeline'; id: string; group: ChatMessage[] }

/**
 * 把连续的过程消息收拢成时间线项；其余消息（user/assistant/gate/纯思考）原样成项。
 * 只有含 tool_call 的过程组才包成时间线；纯思考组拆回 ThinkingBlock（保持原观感）。
 */
function buildRenderItems(messages: ChatMessage[]): RenderItem[] {
  const items: RenderItem[] = []
  let buf: ChatMessage[] = []
  const flush = () => {
    if (buf.length === 0) return
    if (buf.some((m) => m.role === 'tool_call')) {
      items.push({ kind: 'timeline', id: `tl-${buf[0].id}`, group: buf })
    } else {
      for (const m of buf) items.push({ kind: 'msg', m })
    }
    buf = []
  }
  for (const m of messages) {
    if (isProcessMessage(m)) {
      buf.push(m)
    } else {
      flush()
      items.push({ kind: 'msg', m })
    }
  }
  flush()
  return items
}

/** assistant 消息后向收集相邻 tool_use_id（反馈飞轮 phase A：评一条消息带上它调的工具） */
function collectToolUseIds(messages: ChatMessage[]): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role !== 'assistant') continue
    const collected: string[] = []
    for (let j = i + 1; j < messages.length; j++) {
      const next = messages[j]
      if (next.role === 'tool_call' && next.tool_use_id) collected.push(next.tool_use_id)
      else if (next.role === 'tool_result') continue
      else break
    }
    if (collected.length > 0) map.set(messages[i].id, collected)
  }
  return map
}

interface Props {
  messages: ChatMessage[]
  status: AgentStatus
  activeTool: ActiveToolHint | null
  onDecideGate: (shortId: string, decision: 'approved' | 'rejected', note?: string) => void
  // 执行结果满意度闭环: run_review 卡拍板上抛 ChatLayout (仿 onDecideGate 的链)
  onRunReview: (reviewId: string, decision: 'continue' | 'finish' | 'regen', payload?: { category?: string; note?: string }) => void
  // agent 忙碌态 (含 waiting_gate + running, ChatLayout 统一算) — 禁点满意度卡, 防一键掐掉等审批的运行
  reviewBusy: boolean
  // 流内技能建议卡 4 个拍板回调 (打包成对象, 防 props 爆炸; 编排在 ChatLayout)
  onSkillSuggest: {
    run: (id: string, skillId: string, prompt: string) => void
    direct: (id: string) => void
    draft: (prompt: string) => void
    dismiss: (id: string) => void
  }
}

/**
 * 切片 3: 消息流 + 4 状态机 pulse
 *
 * 渲染规则:
 * - user / assistant → MessageBubble
 * - tool_call → ToolCallChip (跟 message stream 左对齐, ml-11 跟 assistant 头像对齐)
 * - tool_result → ToolResultCard (附件 + raw JSON; ml-11 同上)
 * - human_gate → HumanGateCard (老板批/驳)
 * - run_review → RunReviewCard (task_done 后合成的满意度卡; 不并入时间线, 独立渲染)
 * - skill_suggest → SkillSuggestCard (handleUserSend 命中技能关键词合成的流内建议卡; 同上独立渲染)
 * - system + text 含 thinking → ThinkingBlock (淡灰斜体, 折叠)
 * - 末尾根据 status 加 pulse (thinking / tool_running)
 */
export function MessageStream({ messages, status, activeTool, onDecideGate, onRunReview, reviewBusy, onSkillSuggest }: Props) {
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, status])

  // 找最新一个 thinking (role='system'+text) 让它默认展开, 其他折叠
  // 老板话术: "把思考思路都扩展输出给用户" — 默认展开省手点 (仅独立思考块; 时间线内思考自带折叠)
  const lastThinkingId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'system' && messages[i].text) return messages[i].id
    }
    return null
  }, [messages])

  // 过程消息收拢成"执行过程"时间线; 其余原样
  const items = useMemo(() => buildRenderItems(messages), [messages])
  // 最新一组时间线默认展开 (老板"默认展开省手点"); 历史组折叠
  const lastTimelineId = useMemo(() => {
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].kind === 'timeline') return (items[i] as { id: string }).id
    }
    return null
  }, [items])
  const toolUseIdsByAssistant = useMemo(() => collectToolUseIds(messages), [messages])
  const lastMsgId = messages.length > 0 ? messages[messages.length - 1].id : null

  return (
    <div className="flex-1 overflow-y-auto px-6 pb-32 pt-6 bg-claude-bg dark:bg-claude-bgDark">
      <div className="max-w-3xl mx-auto flex flex-col gap-5">
        {items.map((it) => {
          if (it.kind === 'timeline') {
            return (
              <ExecutionTimeline
                key={it.id}
                group={it.group}
                allMessages={messages}
                latest={it.id === lastTimelineId}
                sessionId={it.group[0]?.session_id}
              />
            )
          }

          const m = it.m

          if (m.role === 'user' || m.role === 'assistant') {
            return (
              <MessageBubble
                key={m.id}
                role={m.role}
                text={m.text || ''}
                streaming={m.role === 'assistant' && m.id === lastMsgId && status === 'thinking'}
                messageId={m.id}
                sessionId={m.session_id}
                toolUseIds={m.role === 'assistant' ? toolUseIdsByAssistant.get(m.id) : undefined}
              />
            )
          }

          if (m.role === 'human_gate' && m.gate_short_id) {
            return (
              <HumanGateCard
                key={m.id}
                shortId={m.gate_short_id}
                summary={m.gate_summary || ''}
                decision={m.gate_decision || 'pending'}
                onDecide={(d, n) => onDecideGate(m.gate_short_id!, d, n)}
              />
            )
          }

          // 执行结果满意度闭环: task_done 后合成的 run_review 卡
          if (m.role === 'run_review') {
            return (
              <RunReviewCard
                key={m.id}
                reviewId={m.id}
                decision={m.review_decision}
                busy={reviewBusy}
                onDecide={(d, payload) => onRunReview(m.id, d, payload)}
              />
            )
          }

          // 流内技能建议卡 (handleUserSend / Ctrl+J / "/" 行内菜单合成; 不进时间线)
          if (m.role === 'skill_suggest') {
            return (
              <SkillSuggestCard
                key={m.id}
                message={m}
                busy={reviewBusy}
                onRun={onSkillSuggest.run}
                onDirectSend={onSkillSuggest.direct}
                onDraft={onSkillSuggest.draft}
                onDismiss={onSkillSuggest.dismiss}
              />
            )
          }

          // 独立思考块 (没跟工具同组; 从 system 类 chunk 来)
          if (m.role === 'system' && m.text) {
            return (
              <ThinkingBlock
                key={m.id}
                text={m.text}
                defaultOpen={m.id === lastThinkingId}
              />
            )
          }

          // 落单的 tool_result (没配对 tool_call): 只渲染视觉附件 (image/video/markdown/table)
          if (m.role === 'tool_result') {
            const visualAttachments = (m.attachments || []).filter((a) => a.type !== 'json')
            if (visualAttachments.length === 0) return null
            return (
              <div key={m.id} className="self-start ml-11">
                <ToolResultCard attachments={visualAttachments} rawResult={m.raw_result} />
              </div>
            )
          }

          return null
        })}

        {status === 'thinking' && <ThinkingPulse />}
        {status === 'tool_running' && <ToolRunningPulse activeTool={activeTool} />}

        <div ref={bottomRef} />
      </div>
    </div>
  )
}

/** "Claude 思考中..." 脉动 */
function ThinkingPulse() {
  return (
    <div className={cn(
      'self-start ml-11 inline-flex items-center gap-2.5',
      'text-xs text-claude-textSoft dark:text-claude-textSoftDark italic',
    )}>
      <span className="flex items-center gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse" />
        <span
          className="w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse"
          style={{ animationDelay: '0.2s' }}
        />
        <span
          className="w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse"
          style={{ animationDelay: '0.4s' }}
        />
      </span>
      <span>Claude 思考中…</span>
    </div>
  )
}

/** "正在调 query_costs..." 脉动 */
function ToolRunningPulse({ activeTool }: { activeTool: ActiveToolHint | null }) {
  const name = activeTool?.tool_name || '工具'
  return (
    <div className={cn(
      'self-start ml-11 inline-flex items-center gap-2',
      'text-xs text-claude-textSoft dark:text-claude-textSoftDark',
      'px-2.5 py-1 rounded-full',
      'bg-claude-accentBg dark:bg-claude-accentBgDark',
      'border border-claude-accentSoft/40 dark:border-claude-accentSoftDark/40',
    )}>
      <Wrench className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
      <Loader2 className="w-3 h-3 animate-spinner-rotate text-claude-accent dark:text-claude-accentDark" />
      <span>正在调 <span className="font-medium text-claude-text dark:text-claude-textDark">{name}</span>…</span>
    </div>
  )
}
