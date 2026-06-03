// src/renderer/components/analysis/ProposalsInbox.tsx
//
// 原生分析界面 MVP (蓝图 §6 + §6.2 诊断官): 分析侧改进建议收件箱.
// mode='analysis' 的 improvement_proposals; 老板三态拍板 [接受][忽略][snooze].
// 走 KE REST (复用 snooze/resolved_at 逻辑); 拍板成功后从列表移除.
import { useState } from 'react'
import { Lightbulb, Check, BellOff, Clock, Loader2, ChevronDown, ChevronRight } from 'lucide-react'
import type { ProposalCard } from '@shared/types'
import { cn } from '@/lib/cn'

const CONFIDENCE_LABELS: Record<string, string> = {
  preliminary: '初步',
  moderate: '中等',
  strong: '较强',
}

interface Props {
  proposals: ProposalCard[]
  loading?: boolean
  onResolve: (id: string, action: 'accept' | 'ignore' | 'snooze', snoozeDays?: number) => Promise<void>
}

export function ProposalsInbox({ proposals, loading, onResolve }: Props) {
  if (loading) {
    return (
      <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
        加载改进建议中...
      </div>
    )
  }
  if (proposals.length === 0) {
    return (
      <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-6 flex flex-col items-center gap-1 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
        <Lightbulb className="w-5 h-5 text-claude-textWeak" />
        <span>暂无分析侧改进建议</span>
        <span className="text-[10px]">诊断官 (分析模式) 攒够样本后会推到这里</span>
      </div>
    )
  }
  return (
    <div className="space-y-2.5">
      {proposals.map((p) => (
        <ProposalItem key={p.id} p={p} onResolve={onResolve} />
      ))}
    </div>
  )
}

function ProposalItem({ p, onResolve }: { p: ProposalCard; onResolve: Props['onResolve'] }) {
  const [busy, setBusy] = useState<'accept' | 'ignore' | 'snooze' | null>(null)
  const [expanded, setExpanded] = useState(false)

  const act = async (action: 'accept' | 'ignore' | 'snooze') => {
    setBusy(action)
    try { await onResolve(p.id, action, action === 'snooze' ? 7 : undefined) } finally { setBusy(null) }
  }

  return (
    <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-3.5">
      <div className="flex items-start gap-2.5">
        <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-claude-accent dark:text-claude-accentDark" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-claude-text dark:text-claude-textDark">
              {p.title}
            </span>
            <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-claude-bg dark:bg-claude-bgDark text-claude-textSoft dark:text-claude-textSoftDark border border-claude-borderSoft dark:border-claude-borderSoftDark">
              优先级 {p.priority.toFixed(0)}
            </span>
            <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-claude-bg dark:bg-claude-bgDark text-claude-textWeak dark:text-claude-textWeakDark">
              {CONFIDENCE_LABELS[p.confidence] || p.confidence} · 样本 {p.sample_size}
            </span>
            {p.occurrences > 1 && (
              <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-claude-warning/15 text-claude-warning">
                ×{p.occurrences}
              </span>
            )}
          </div>

          <p className="text-[11.5px] text-claude-textSoft dark:text-claude-textSoftDark mt-1 leading-relaxed">
            {p.observation}
          </p>

          {/* 假设 / 优先级理由折叠 */}
          {(p.hypothesis || p.priority_reason) && (
            <button
              type="button"
              onClick={() => setExpanded((x) => !x)}
              className="mt-1.5 inline-flex items-center gap-0.5 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-textSoft"
            >
              {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              假设 / 理由
            </button>
          )}
          {expanded && (
            <div className="mt-1 pl-2 border-l-2 border-claude-borderSoft dark:border-claude-borderSoftDark space-y-1">
              {p.hypothesis && (
                <p className="text-[10.5px] text-claude-textSoft dark:text-claude-textSoftDark leading-relaxed">
                  <span className="text-claude-textWeak">假设：</span>{p.hypothesis}
                </p>
              )}
              {p.priority_reason && (
                <p className="text-[10.5px] text-claude-textSoft dark:text-claude-textSoftDark leading-relaxed">
                  <span className="text-claude-textWeak">优先级理由：</span>{p.priority_reason}
                </p>
              )}
              <p className="text-[9.5px] text-claude-textWeak dark:text-claude-textWeakDark">
                来源 {p.source}
              </p>
            </div>
          )}

          {/* 三态按钮 */}
          <div className="flex items-center gap-1.5 mt-2.5">
            <button
              type="button"
              onClick={() => act('accept')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm bg-claude-success/15 text-claude-success border border-claude-success/30 hover:bg-claude-success/25 disabled:opacity-50"
              title="接受 (标 accepted)"
            >
              {busy === 'accept' ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <Check className="w-3 h-3" strokeWidth={3} />}
              接受
            </button>
            <button
              type="button"
              onClick={() => act('ignore')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark disabled:opacity-50"
              title="忽略 (不再提醒同类)"
            >
              {busy === 'ignore' ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <BellOff className="w-3 h-3" />}
              忽略
            </button>
            <button
              type="button"
              onClick={() => act('snooze')}
              disabled={busy !== null}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark disabled:opacity-50"
              title="先放放 (7 天后再 resurface)"
            >
              {busy === 'snooze' ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <Clock className="w-3 h-3" />}
              先放放
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
