import { useState } from 'react'
import { ThumbsUp, ThumbsDown, Check } from 'lucide-react'
import type { MessageRatingCategory } from '@shared/types'
import { CATEGORY_LABELS } from './MessageFeedback'
import { cn } from '@/lib/cn'

/**
 * 执行结果满意度闭环 (交互便捷性 Track 第 2 棒, 2026-06-11)
 *
 * task_done 后 useAgentChat 在消息流末尾合成一张 role='run_review' 卡:
 * 「这轮结果怎么样?」三按钮 = 给目标 assistant 消息打 👍/👎 (反馈飞轮入库) +
 * 按需自动发下一句 (「继续」 / 不发 / 「重来，这次注意：...」), 编排在 ChatLayout。
 *
 * 易失性约定: 合成卡片只活在本次会话内存 —— 重开会话时 history 重放不含
 * run_review 消息, 卡片消失属预期行为 (不落库、不进 history-reader)。
 */

interface Props {
  reviewId: string
  /** 已决态 'continue' | 'finish' | 'regen'; undefined = 未决活卡 */
  decision?: string
  /** 当前任务还在跑 (thinking/tool_running) → 三按钮禁点 */
  busy: boolean
  onDecide: (d: 'continue' | 'finish' | 'regen', payload?: { category?: string; note?: string }) => void
}

const DECIDED_LABELS: Record<string, string> = {
  continue: '已继续',
  finish: '已收工',
  regen: '已重新生成',
}

export function RunReviewCard({ reviewId, decision, busy, onDecide }: Props) {
  // 👎 点开的内联小面板 (分类 + 备注 → 确认重新生成)
  const [panelOpen, setPanelOpen] = useState(false)
  const [category, setCategory] = useState<MessageRatingCategory | ''>('')
  const [note, setNote] = useState('')

  // === 已决态: 单行置灰 chip ===
  if (decision) {
    return (
      <div
        data-review-id={reviewId}
        className={cn(
          'self-start ml-11 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px]',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'border border-claude-borderSoft dark:border-claude-borderSoftDark',
          'text-claude-textWeak dark:text-claude-textWeakDark',
        )}
      >
        <Check className="w-2.5 h-2.5" strokeWidth={3} />
        <span>{DECIDED_LABELS[decision] || decision}</span>
      </div>
    )
  }

  const btnBase = cn(
    'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-claude-sm text-xs border bg-transparent transition-colors',
    busy && 'opacity-50 cursor-not-allowed',
  )

  // === 未决态: 横向窄卡 (视觉低调不抢内容) ===
  return (
    <div
      data-review-id={reviewId}
      className={cn(
        'self-start ml-11 max-w-2xl rounded-claude-md px-3 py-2',
        'bg-claude-card dark:bg-claude-cardDark',
        'border border-claude-border dark:border-claude-borderDark',
      )}
    >
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
          这轮结果怎么样？
        </span>
        <button
          type="button"
          disabled={busy}
          title={busy ? '等当前任务跑完' : '打 👍 并自动发「继续」'}
          onClick={() => onDecide('continue')}
          className={cn(
            btnBase,
            'border-claude-success/60 text-claude-success',
            !busy && 'hover:bg-claude-success/10',
          )}
        >
          <ThumbsUp className="w-3 h-3" />
          满意 · 继续
        </button>
        <button
          type="button"
          disabled={busy}
          title={busy ? '等当前任务跑完' : '打 👍, 这轮到此为止'}
          onClick={() => onDecide('finish')}
          className={cn(
            btnBase,
            'border-claude-border dark:border-claude-borderDark',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            !busy && 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
          )}
        >
          <Check className="w-3 h-3" />
          满意 · 收工
        </button>
        <button
          type="button"
          disabled={busy}
          title={busy ? '等当前任务跑完' : '打 👎 并自动发重跑指令'}
          onClick={() => setPanelOpen((open) => !open)}
          className={cn(
            btnBase,
            'border-claude-error/60 text-claude-error',
            !busy && 'hover:bg-claude-error/10',
          )}
        >
          <ThumbsDown className="w-3 h-3" />
          不满意 · 重新生成
        </button>
      </div>

      {/* 👎 内联小面板: 分类(可不选) + 备注(拼进重跑指令) */}
      {panelOpen && (
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MessageRatingCategory | '')}
            className={cn(
              'px-2 py-1 text-xs rounded-claude-sm',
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
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="哪里不行/这次怎么改（会拼进重跑指令）"
            className={cn(
              'flex-1 min-w-[200px] px-2 py-1 text-xs rounded-claude-sm',
              'bg-claude-bg dark:bg-claude-bgDark',
              'border border-claude-borderSoft dark:border-claude-borderSoftDark',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
              'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
            )}
          />
          <button
            type="button"
            disabled={busy}
            title={busy ? '等当前任务跑完' : undefined}
            onClick={() => onDecide('regen', {
              category: category || undefined,
              note: note.trim() || undefined,
            })}
            className={cn(
              'px-3 py-1 text-xs rounded-claude-sm font-medium',
              'bg-claude-error text-white hover:opacity-90 transition-opacity',
              busy && 'opacity-50 cursor-not-allowed',
            )}
          >
            确认重新生成
          </button>
        </div>
      )}
    </div>
  )
}
