import { useEffect, useRef, useState } from 'react'
import { Bug, X, Check, Loader2 } from 'lucide-react'
import type { BugTag, IpcReportBugArg } from '@shared/types'
import { cn } from '@/lib/cn'

/**
 * Bug 记忆库 phase A+ (2026-05-28)
 *
 * 🐛 按钮 — 挂在每条消息/每个 tool call 旁边. 老板点击弹一个嵌入式 popover
 * 报 bug. 提交后 chip 变 ✓ "已记入 #abcd1234".
 *
 * 老板痛点: 同一 bug 修了再犯, 没人记得到底是啥. 报 bug 后这条进 KE bug 库,
 * 下次 Claude spawn 时自动 inject 让它绕开同一坑.
 *
 * 用法 (内嵌, 不弹全屏 modal, 跟 MessageFeedback 风格统一):
 *   <BugReportButton
 *     // 默认就是 "对这条消息/这个 tool call 报 bug" 的上下文
 *     sessionId={sessionId}
 *     messageId={messageId}
 *     toolUseId={toolUseId}
 *     visible={hover}   // hover 才显示 (跟 MessageFeedback 一致)
 *     contextLabel="ToolCallChip · query_costs"  // popover 标题用
 *   />
 */

const TAG_LABELS: Record<BugTag, string> = {
  ui: 'UI',
  ipc: 'IPC',
  ke: 'KE',
  claude: 'Claude',
  electron: 'Electron',
  data: '数据',
  other: '其他',
}

type State =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'done'; bugId: string }
  | { kind: 'failed'; reason: string }

interface Props {
  sessionId?: string
  messageId?: string
  toolUseId?: string
  /** hover 才显示, leave 后渐隐 (跟 MessageFeedback 同) */
  visible: boolean
  /** popover 标题里加段上下文, 如 "ToolCallChip · query_costs" */
  contextLabel?: string
  /** 按钮额外样式 (调位置/尺寸用) */
  className?: string
}

export function BugReportButton({
  sessionId,
  messageId,
  toolUseId,
  visible,
  contextLabel,
  className,
}: Props) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [symptom, setSymptom] = useState('')
  const [trigger, setTrigger] = useState('')
  const [tags, setTags] = useState<BugTag[]>([])
  const popoverRef = useRef<HTMLDivElement | null>(null)

  // 点 popover 外关
  useEffect(() => {
    if (!popoverOpen) return
    const handler = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false)
      }
    }
    window.addEventListener('mousedown', handler)
    return () => window.removeEventListener('mousedown', handler)
  }, [popoverOpen])

  const reset = () => {
    setTitle('')
    setSymptom('')
    setTrigger('')
    setTags([])
  }

  const toggleTag = (t: BugTag) => {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }

  const submit = async () => {
    if (!title.trim() || !symptom.trim()) {
      setState({ kind: 'failed', reason: '标题和症状必填' })
      return
    }
    setState({ kind: 'submitting' })
    const payload: IpcReportBugArg = {
      title: title.trim(),
      symptom: symptom.trim(),
      trigger_conditions: trigger.trim() || undefined,
      tags: tags.length > 0 ? tags : undefined,
      session_id: sessionId,
      message_id: messageId,
      tool_use_id: toolUseId,
      client_log_ids: [], // MVP 先空
    }
    const resp = await window.api.reportBug(payload)
    if (resp.ok) {
      setState({ kind: 'done', bugId: resp.bug_id || '?' })
      setPopoverOpen(false)
      reset()
    } else {
      setState({ kind: 'failed', reason: resp.error || 'unknown' })
    }
  }

  // 已提交 → chip 状态 (跟 MessageFeedback 风格)
  if (state.kind === 'done') {
    const shortId = state.bugId.length > 8 ? `#${state.bugId.slice(0, 8)}` : `#${state.bugId}`
    return (
      <div
        className={cn(
          'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] transition-opacity',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'border border-claude-borderSoft dark:border-claude-borderSoftDark',
          'text-claude-textSoft dark:text-claude-textSoftDark',
          visible || popoverOpen ? 'opacity-100' : 'opacity-60',
          className,
        )}
        title={`Bug ID: ${state.bugId}`}
      >
        <Check className="w-2.5 h-2.5 text-claude-success" strokeWidth={3} />
        <span>已记入 {shortId}</span>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative inline-flex items-center transition-opacity',
        visible || popoverOpen ? 'opacity-100' : 'opacity-0 pointer-events-none',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setPopoverOpen(!popoverOpen)}
        disabled={state.kind === 'submitting'}
        title="🐛 报 bug — 进 bug 库, 下次 Claude 自动避坑"
        className={cn(
          'w-6 h-6 inline-flex items-center justify-center rounded-md',
          'text-claude-textWeak dark:text-claude-textWeakDark',
          'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
          'hover:text-claude-error',
          'transition-colors',
          state.kind === 'submitting' && 'opacity-50 cursor-wait',
        )}
      >
        {state.kind === 'submitting' ? (
          <Loader2 className="w-3 h-3 animate-spinner-rotate" />
        ) : (
          <Bug className="w-3 h-3" />
        )}
      </button>

      {state.kind === 'failed' && !popoverOpen && (
        <span className="ml-1 text-[9px] text-claude-error">报错 ({state.reason})</span>
      )}

      {popoverOpen && (
        <div
          ref={popoverRef}
          className={cn(
            'absolute z-30 top-full mt-1 right-0',
            'w-80 p-3 rounded-claude-md shadow-lg',
            'bg-claude-card dark:bg-claude-cardDark',
            'border border-claude-border dark:border-claude-borderDark',
            'flex flex-col gap-2.5',
          )}
        >
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <span className="text-xs font-semibold text-claude-text dark:text-claude-textDark">
                🐛 报 bug
              </span>
              {contextLabel && (
                <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark mt-0.5">
                  上下文: {contextLabel}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
              title="关"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="标题 (一句话) *"
            className={cn(
              'w-full px-2 py-1.5 text-xs rounded-claude-sm',
              'bg-claude-bg dark:bg-claude-bgDark',
              'border border-claude-borderSoft dark:border-claude-borderSoftDark',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
              'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
            )}
          />

          <textarea
            value={symptom}
            onChange={(e) => setSymptom(e.target.value)}
            placeholder="症状 (具体哪儿不对/期望啥) *"
            rows={3}
            className={cn(
              'w-full px-2 py-1.5 text-xs rounded-claude-sm resize-none',
              'bg-claude-bg dark:bg-claude-bgDark',
              'border border-claude-borderSoft dark:border-claude-borderSoftDark',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
              'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
            )}
          />

          <textarea
            value={trigger}
            onChange={(e) => setTrigger(e.target.value)}
            placeholder="触发条件 (操作步骤, 选填)"
            rows={2}
            className={cn(
              'w-full px-2 py-1.5 text-xs rounded-claude-sm resize-none',
              'bg-claude-bg dark:bg-claude-bgDark',
              'border border-claude-borderSoft dark:border-claude-borderSoftDark',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
              'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
            )}
          />

          <div className="flex flex-wrap gap-1">
            {(Object.keys(TAG_LABELS) as BugTag[]).map((t) => {
              const active = tags.includes(t)
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleTag(t)}
                  className={cn(
                    'px-2 py-0.5 text-[10px] rounded-full border transition-colors',
                    active
                      ? 'bg-claude-accent dark:bg-claude-accentDark text-white border-claude-accent dark:border-claude-accentDark'
                      : 'bg-claude-bg dark:bg-claude-bgDark border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:border-claude-accent dark:hover:border-claude-accentDark',
                  )}
                >
                  {TAG_LABELS[t]}
                </button>
              )
            })}
          </div>

          {state.kind === 'failed' && (
            <span className="text-[10px] text-claude-error">报错: {state.reason}</span>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => { setPopoverOpen(false); reset() }}
              className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => { void submit() }}
              disabled={state.kind === 'submitting' || !title.trim() || !symptom.trim()}
              className={cn(
                'px-3 py-1 text-xs rounded-claude-sm font-medium',
                'bg-claude-accent dark:bg-claude-accentDark text-white',
                'hover:opacity-90 transition-opacity',
                (state.kind === 'submitting' || !title.trim() || !symptom.trim()) &&
                  'opacity-50 cursor-not-allowed',
              )}
            >
              {state.kind === 'submitting' ? '提交中...' : '提交'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
