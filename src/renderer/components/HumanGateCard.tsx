import { CheckCircle2, XCircle, Shield } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/cn'

interface Props {
  shortId: string
  summary: string
  decision: 'pending' | 'approved' | 'rejected'
  onDecide: (decision: 'approved' | 'rejected', note?: string) => void
}

export function HumanGateCard({ shortId, summary, decision, onDecide }: Props) {
  const [note, setNote] = useState('')
  return (
    <div className={cn(
      'max-w-2xl rounded-claude-lg border-2 p-4 self-start',
      'border-claude-warning/60',
      'bg-claude-accentBg/60 dark:bg-claude-accentBgDark/40 backdrop-blur',
    )}>
      <div className="flex items-center gap-2 mb-2">
        <Shield className="w-4 h-4 text-claude-warning" />
        <span className="text-sm font-semibold text-claude-text dark:text-claude-textDark">
          需要你点头
        </span>
        <span className="text-[10px] text-claude-warning font-mono">{shortId}</span>
      </div>
      <p className="text-sm text-claude-text dark:text-claude-textDark mb-3 whitespace-pre-wrap">
        {summary}
      </p>
      {decision === 'pending' ? (
        <>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="备注（可选）"
            className={cn(
              'w-full px-2.5 py-1.5 text-xs rounded-claude-sm mb-2 focus:outline-none',
              'border border-claude-warning/40',
              'bg-claude-card dark:bg-claude-cardDark',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak',
              'focus:border-claude-warning',
            )}
          />
          <div className="flex gap-2">
            <button
              onClick={() => onDecide('approved', note)}
              className={cn(
                'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-xs',
                'bg-claude-success text-white hover:opacity-90',
              )}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              通过
            </button>
            <button
              onClick={() => onDecide('rejected', note)}
              className={cn(
                'flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-xs',
                'bg-claude-error text-white hover:opacity-90',
              )}
            >
              <XCircle className="w-3.5 h-3.5" />
              驳回
            </button>
          </div>
        </>
      ) : (
        <div className="text-xs">
          {decision === 'approved' ? (
            <span className="text-claude-success">✓ 已通过</span>
          ) : (
            <span className="text-claude-error">✗ 已驳回</span>
          )}
        </div>
      )}
    </div>
  )
}
