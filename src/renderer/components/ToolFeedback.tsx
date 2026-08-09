import { useState, useEffect, useRef } from 'react'
import { ThumbsUp, ThumbsDown, X, Check, Loader2 } from 'lucide-react'
import type { MessageRatingCategory, IpcRateToolCallArg } from '@shared/types'
import { cn } from '@/lib/cn'

/**
 * 工具级反馈（块2 · 2026-05-29）
 *
 * 给一个 ToolCallChip 加 hover 👍👎，👎 时弹分类/备注。提交走 rateToolCall →
 * KE /api/v1/mcp/tool-calls/rate-recent（按 tool_name 取最近一条解析 call_id，
 * 写 mcp.tool_calls.user_rating + rating_category → feedback_digest cron 能聚类）。
 *
 * 跟 MessageFeedback 同款交互，但按 tool_name 评（桌面拿不到 mcp.tool_calls.id）。
 */

const CATEGORY_LABELS: Record<MessageRatingCategory, string> = {
  prompt_bad: '提示词不对',
  tradeoff_wrong: '取舍/重点错了',
  factual_error: '事实/数据错',
  tone_off: '语气/风格不对',
  wrong_tool: '调错 tool / 漏调 tool',
  incomplete: '答得不完整',
  other: '其他',
}

type FeedbackState =
  | { kind: 'idle' }
  | { kind: 'submitting' }
  | { kind: 'done'; rating: 'good' | 'bad'; category?: MessageRatingCategory }
  | { kind: 'failed'; reason: string }

interface Props {
  /** 这条 chip 的 tool 名 — KE 按它取最近一条调用评分 */
  toolName: string
  /** hover 才显示 */
  visible: boolean
}

export function ToolFeedback({ toolName, visible }: Props) {
  const [state, setState] = useState<FeedbackState>({ kind: 'idle' })
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [category, setCategory] = useState<MessageRatingCategory | ''>('')
  const [note, setNote] = useState('')
  const popoverRef = useRef<HTMLDivElement | null>(null)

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

  const submit = async (rating: 'good' | 'bad', cat?: MessageRatingCategory, n?: string) => {
    setState({ kind: 'submitting' })
    const payload: IpcRateToolCallArg = {
      tool_name: toolName,
      rating,
      category: cat,
      note: n?.trim() || undefined,
    }
    const resp = await window.api.rateToolCall(payload)
    if (resp.ok) {
      setState({ kind: 'done', rating, category: cat })
      setPopoverOpen(false)
    } else {
      setState({ kind: 'failed', reason: resp.error || 'unknown' })
    }
  }

  const onClickGood = () => {
    if (state.kind === 'done') {
      setState({ kind: 'idle' })
      return
    }
    submit('good').catch(() => undefined)
  }

  const onClickBad = () => {
    if (state.kind === 'done') {
      setState({ kind: 'idle' })
      return
    }
    setPopoverOpen(true)
  }

  if (state.kind === 'done') {
    const isGood = state.rating === 'good'
    return (
      <div
        className={cn(
          'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] transition-opacity',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'border border-claude-borderSoft dark:border-claude-borderSoftDark',
          'text-claude-textSoft dark:text-claude-textSoftDark',
          visible || popoverOpen ? 'opacity-100' : 'opacity-60',
        )}
      >
        <Check className="w-2.5 h-2.5 text-claude-success" strokeWidth={3} />
        <span>{isGood ? '已 👍' : '已 👎'}</span>
        {!isGood && state.category && (
          <span className="text-claude-textWeak dark:text-claude-textWeakDark">
            · {CATEGORY_LABELS[state.category]}
          </span>
        )}
        <button
          type="button"
          onClick={isGood ? onClickGood : onClickBad}
          title="编辑反馈"
          className="ml-1 text-[9px] underline hover:text-claude-accent dark:hover:text-claude-accentDark"
        >
          改
        </button>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative inline-flex items-center gap-0.5 transition-opacity',
        visible || popoverOpen ? 'opacity-100' : 'opacity-0 pointer-events-none',
      )}
    >
      <button
        type="button"
        onClick={onClickGood}
        disabled={state.kind === 'submitting'}
        title="这个 tool 调得对"
        className={cn(
          'w-6 h-6 inline-flex items-center justify-center rounded-md',
          'text-claude-textWeak dark:text-claude-textWeakDark',
          'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
          'hover:text-claude-accent dark:hover:text-claude-accentDark',
          'transition-colors',
          state.kind === 'submitting' && 'opacity-50 cursor-wait',
        )}
      >
        {state.kind === 'submitting' ? (
          <Loader2 className="w-3 h-3 animate-spinner-rotate" />
        ) : (
          <ThumbsUp className="w-3 h-3" />
        )}
      </button>
      <button
        type="button"
        onClick={onClickBad}
        disabled={state.kind === 'submitting'}
        title="这个 tool 调错了/参数不对"
        className={cn(
          'w-6 h-6 inline-flex items-center justify-center rounded-md',
          'text-claude-textWeak dark:text-claude-textWeakDark',
          'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
          'hover:text-claude-error',
          'transition-colors',
        )}
      >
        <ThumbsDown className="w-3 h-3" />
      </button>

      {state.kind === 'failed' && (
        <span className="ml-1 text-[9px] text-claude-error">
          反馈失败 ({state.reason})
        </span>
      )}

      {popoverOpen && (
        <div
          ref={popoverRef}
          className={cn(
            'absolute z-20 top-full mt-1 right-0',
            'w-72 p-3 rounded-claude-md shadow-lg',
            'bg-claude-card dark:bg-claude-cardDark',
            'border border-claude-border dark:border-claude-borderDark',
            'flex flex-col gap-2.5',
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-claude-text dark:text-claude-textDark">
              这个 tool 哪儿不对?
            </span>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
              title="关"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MessageRatingCategory | '')}
            className={cn(
              'w-full px-2 py-1.5 text-xs rounded-claude-sm',
              'bg-claude-bg dark:bg-claude-bgDark',
              'border border-claude-borderSoft dark:border-claude-borderSoftDark',
              'text-claude-text dark:text-claude-textDark',
              'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
            )}
          >
            <option value="">选个分类...</option>
            {(Object.keys(CATEGORY_LABELS) as MessageRatingCategory[]).map((k) => (
              <option key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </option>
            ))}
          </select>

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="调错 tool / 参数错 / 漏调，写一句后续好改 skill"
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

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => submit('bad').catch(() => undefined)}
              disabled={state.kind === 'submitting'}
              className={cn(
                'text-[10.5px] text-claude-textSoft dark:text-claude-textSoftDark',
                'underline hover:text-claude-text dark:hover:text-claude-textDark',
                state.kind === 'submitting' && 'opacity-50 cursor-wait',
              )}
            >
              跳过分类直接提交
            </button>
            <button
              type="button"
              onClick={() => submit('bad', category || undefined, note).catch(() => undefined)}
              disabled={state.kind === 'submitting'}
              className={cn(
                'px-3 py-1 text-xs rounded-claude-sm font-medium',
                'bg-claude-accent dark:bg-claude-accentDark text-white',
                'hover:opacity-90 transition-opacity',
                state.kind === 'submitting' && 'opacity-50 cursor-wait',
              )}
            >
              {state.kind === 'submitting' ? '提交中...' : '提交反馈'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
