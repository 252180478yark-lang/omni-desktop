import { useEffect, useRef } from 'react'
import { Loader2, Wrench } from 'lucide-react'
import type { ChatMessage } from '@shared/types'
import type { ActiveToolHint, AgentStatus } from '@/hooks/useAgentChat'
import { MessageBubble } from './MessageBubble'
import { ToolCallChip } from './ToolCallChip'
import { ToolResultCard } from './ToolResultCard'
import { HumanGateCard } from './HumanGateCard'
import { ThinkingBlock } from './ThinkingBlock'
import { cn } from '@/lib/cn'

interface Props {
  messages: ChatMessage[]
  status: AgentStatus
  activeTool: ActiveToolHint | null
  onDecideGate: (shortId: string, decision: 'approved' | 'rejected', note?: string) => void
}

/**
 * 切片 3: 消息流 + 4 状态机 pulse
 *
 * 渲染规则:
 * - user / assistant → MessageBubble
 * - tool_call → ToolCallChip (跟 message stream 左对齐, ml-11 跟 assistant 头像对齐)
 * - tool_result → ToolResultCard (附件 + raw JSON; ml-11 同上)
 * - human_gate → HumanGateCard (老板批/驳)
 * - system + text 含 thinking → ThinkingBlock (淡灰斜体, 折叠)
 * - 末尾根据 status 加 pulse (thinking / tool_running)
 */
export function MessageStream({ messages, status, activeTool, onDecideGate }: Props) {
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, status])

  // 找最新一个 thinking (role='system'+text) 让它默认展开, 其他折叠
  // 老板话术: "把思考思路都扩展输出给用户" — 默认展开省手点
  const lastThinkingId = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role === 'system' && m.text) return m.id
    }
    return null
  })()

  return (
    <div className="flex-1 overflow-y-auto px-6 pb-32 pt-6 bg-claude-bg dark:bg-claude-bgDark">
      <div className="max-w-3xl mx-auto flex flex-col gap-5">
        {messages.map((m, idx) => {
          const isLast = idx === messages.length - 1

          if (m.role === 'user' || m.role === 'assistant') {
            // 反馈飞轮 phase A: 给 assistant 消息收集相邻 tool_call 的 tool_use_id
            // (chunk 里 text + tool_use 同一 message.id 但 ChatMessage 里被拆成多条;
            // 走后向收集到下一个非 tool 消息为止)
            let toolUseIds: string[] | undefined
            if (m.role === 'assistant') {
              const collected: string[] = []
              for (let j = idx + 1; j < messages.length; j++) {
                const next = messages[j]
                if (next.role === 'tool_call' && next.tool_use_id) {
                  collected.push(next.tool_use_id)
                } else if (next.role === 'tool_result') {
                  // tool_result 跳过 (跟同 tool_use 的 tool_call 配对)
                  continue
                } else {
                  break
                }
              }
              if (collected.length > 0) toolUseIds = collected
            }
            return (
              <MessageBubble
                key={m.id}
                role={m.role}
                text={m.text || ''}
                streaming={m.role === 'assistant' && isLast && status === 'thinking'}
                messageId={m.id}
                sessionId={m.session_id}
                toolUseIds={toolUseIds}
              />
            )
          }

          if (m.role === 'tool_call') {
            return (
              <div key={m.id} className="self-start ml-11">
                <ToolCallChip
                  toolName={m.tool_name || ''}
                  args={m.tool_args}
                  status={m.tool_status || 'pending'}
                  toolUseId={m.tool_use_id}
                  messages={messages}
                  sessionId={m.session_id}
                />
              </div>
            )
          }

          if (m.role === 'tool_result') {
            // 切片 5: raw JSON / trace 由 ToolCallChip 展开渲染, 这里只渲染
            // 视觉附件 (image/video/markdown/table). 没附件就跳过 (chip 那边已显示)
            const visualAttachments = (m.attachments || []).filter(
              (a) => a.type !== 'json',
            )
            if (visualAttachments.length === 0) return null
            return (
              <div key={m.id} className="self-start ml-11">
                <ToolResultCard
                  attachments={visualAttachments}
                  rawResult={m.raw_result}
                />
              </div>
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

          // claude extended thinking content (从 system 类 chunk 来)
          if (m.role === 'system' && m.text) {
            return (
              <ThinkingBlock
                key={m.id}
                text={m.text}
                defaultOpen={m.id === lastThinkingId}
              />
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
