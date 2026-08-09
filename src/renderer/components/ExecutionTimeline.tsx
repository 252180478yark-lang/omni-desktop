import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Brain, ChevronDown, ChevronRight, ListChecks } from 'lucide-react'
import type { ChatMessage } from '@shared/types'
import { cn } from '@/lib/cn'
import { ToolCallChip } from './ToolCallChip'
import { ToolResultCard } from './ToolResultCard'

/**
 * 执行过程时间线（老板"客户端看不到执行过程 → 要一个执行过程展开能力"，蓝图 §1.8 可观测）。
 *
 * 把一段连续的"过程消息"（思考 / 工具调用 / 工具返回）收拢成一张**默认展开、可折叠**的卡片，
 * 串成编号步骤，读起来像"omni 干活的过程"，而不是散落的灰色小 chip。
 *
 * - thinking (role='system'+text) → 💭 思考步（折叠，可展开看原文）
 * - tool_call → 🔧 ToolCallChip（最新一组默认展开 + 折叠态可读小结 + 内部步骤 Phase B）
 * - tool_result → 视觉附件 (图/视频/markdown/table) 挂在工具步下；纯 JSON 返回不单独渲染（chip 里已展开）
 *
 * 消费 messages[]（流式 + 历史重放同源），所以重开的老会话一样能展开看过程。
 */
interface Props {
  /** 连续的过程消息子序列（thinking / tool_call / tool_result） */
  group: ChatMessage[]
  /** 全量消息（ToolCallChip 按 tool_use_id 配对 tool_result 用） */
  allMessages: ChatMessage[]
  /** 最新一组（或正在跑）默认展开 + 内部 chip 自动展开；历史组折叠省视觉 */
  latest?: boolean
  sessionId?: string
}

export function ExecutionTimeline({ group, allMessages, latest = false, sessionId }: Props) {
  const [open, setOpen] = useState(latest)
  // 新一组时间线到来时旧组 latest 翻 false → 同步折叠, 只让最新一组默认展开
  // (useState 只在 mount 取一次, 不同步会多组同时展开 — 审查确认的 stale-prop bug)。
  useEffect(() => { setOpen(latest) }, [latest])

  // 主步骤数 = 思考 + 工具调用（tool_result 是工具返回，挂在工具步下，不单独编号）
  const stepCount = group.filter(
    (m) => (m.role === 'system' && m.text) || m.role === 'tool_call',
  ).length

  let n = 0

  return (
    <div
      className={cn(
        'self-start ml-11 w-full max-w-2xl',
        'rounded-claude-md border',
        'border-claude-borderSoft dark:border-claude-borderSoftDark',
        'bg-claude-bgSoft/30 dark:bg-claude-bgSoftDark/30',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'w-full flex items-center gap-2 px-3 py-2 text-xs',
          'text-claude-textSoft dark:text-claude-textSoftDark',
          'hover:text-claude-text dark:hover:text-claude-textDark transition-colors',
        )}
      >
        <ListChecks className="w-3.5 h-3.5 shrink-0 text-claude-accent dark:text-claude-accentDark" />
        <span className="font-medium text-claude-text dark:text-claude-textDark">执行过程</span>
        <span className="text-claude-textWeak dark:text-claude-textWeakDark font-mono">
          · {stepCount} 步
        </span>
        <span className="ml-auto">
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </span>
      </button>

      {open && (
        <div className="px-2.5 pb-2.5 pt-0.5 flex flex-col gap-2 border-t border-claude-borderSoft dark:border-claude-borderSoftDark">
          {group.map((m) => {
            if (m.role === 'system' && m.text) {
              n += 1
              return (
                <TimelineRow key={m.id} index={n}>
                  {/* 最新一组里思考默认展开 (老板"把思考思路都扩展输出"); 历史组折叠省视觉 */}
                  <ThinkingStep text={m.text} defaultOpen={latest} />
                </TimelineRow>
              )
            }
            if (m.role === 'tool_call') {
              n += 1
              return (
                <TimelineRow key={m.id} index={n}>
                  <ToolCallChip
                    toolName={m.tool_name || ''}
                    args={m.tool_args}
                    status={m.tool_status || 'pending'}
                    toolUseId={m.tool_use_id}
                    messages={allMessages}
                    sessionId={m.session_id || sessionId}
                    defaultOpen={latest}
                  />
                </TimelineRow>
              )
            }
            if (m.role === 'tool_result') {
              // 视觉附件挂工具步下；纯 JSON 返回不在这渲染（ToolCallChip output 已展开）
              const visual = (m.attachments || []).filter((a) => a.type !== 'json')
              if (visual.length === 0) return null
              return (
                <TimelineRow key={m.id} index={null}>
                  <ToolResultCard attachments={visual} rawResult={m.raw_result} />
                </TimelineRow>
              )
            }
            return null
          })}
        </div>
      )}
    </div>
  )
}

/** 时间线一行：左侧编号气泡（或附件用的小连接点）+ 右侧内容 */
function TimelineRow({ index, children }: { index: number | null; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="shrink-0 mt-0.5 w-5 flex justify-center">
        {index !== null ? (
          <span
            className={cn(
              'w-5 h-5 rounded-full flex items-center justify-center',
              'text-[10px] font-mono font-semibold',
              'bg-claude-accentBg dark:bg-claude-accentBgDark',
              'text-claude-accent dark:text-claude-accentDark',
            )}
          >
            {index}
          </span>
        ) : (
          <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-claude-borderSoft dark:bg-claude-borderSoftDark" />
        )}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/** 时间线里的思考步：最新组默认展开，历史组折叠（保持时间线紧凑），点开看原文 */
function ThinkingStep({ text, defaultOpen = false }: { text: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  useEffect(() => { setOpen(defaultOpen) }, [defaultOpen])
  return (
    <div className="text-xs">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'flex items-center gap-1.5 py-0.5',
          'text-claude-textSoft dark:text-claude-textSoftDark',
          'hover:text-claude-text dark:hover:text-claude-textDark transition-colors',
        )}
      >
        <Brain className="w-3.5 h-3.5 shrink-0 text-claude-accent dark:text-claude-accentDark" />
        <span>思考（{text.length} 字）</span>
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
      </button>
      {open && (
        <div
          className={cn(
            'mt-1 italic whitespace-pre-wrap leading-relaxed',
            'text-claude-textSoft dark:text-claude-textSoftDark',
          )}
        >
          {text}
        </div>
      )}
    </div>
  )
}
