// src/renderer/components/analysis/AnomalyCards.tsx
//
// 原生分析界面 MVP (蓝图 §6): 异动卡片.
// - 按 severity 配色 (critical 红 / warning 橙 / info 灰)
// - 显示 as_of; 过期 (as_of 超 24h) 整卡置灰 + 提示"先去抓新数据"
// - 每卡三按钮: [这是预期] (弹窗填窗口天数+原因) / [已处理] / [问原因] (弹归因)
import { useState } from 'react'
import { AlertTriangle, AlertOctagon, Info, Check, CalendarClock, HelpCircle, Loader2, X } from 'lucide-react'
import type { AnomalyCard as AnomalyCardType } from '@shared/types'
import { FreshnessBadge } from './FreshnessBadge'
import { cn } from '@/lib/cn'

const STALE_HOURS = 24

function severityStyle(sev: string | null): { icon: typeof AlertTriangle; color: string; bg: string; label: string } {
  switch (sev) {
    case 'critical':
      return { icon: AlertOctagon, color: 'text-claude-error', bg: 'border-claude-error/40', label: '严重' }
    case 'warning':
      return { icon: AlertTriangle, color: 'text-claude-warning', bg: 'border-claude-warning/40', label: '警告' }
    case 'info':
      return { icon: Info, color: 'text-claude-textSoft dark:text-claude-textSoftDark', bg: 'border-claude-border dark:border-claude-borderDark', label: '提示' }
    default:
      return { icon: Info, color: 'text-claude-textSoft dark:text-claude-textSoftDark', bg: 'border-claude-border dark:border-claude-borderDark', label: sev || '—' }
  }
}

function isStale(asOf: string | null): boolean {
  if (!asOf) return true
  const ageH = (Date.now() - new Date(asOf).getTime()) / 3_600_000
  return ageH > STALE_HOURS
}

interface Props {
  anomalies: AnomalyCardType[]
  loading?: boolean
  // 处置回调 (父层调 IPC + 移除卡片)
  onMarkHandled: (id: number) => Promise<void>
  onMarkExpected: (id: number, reason: string, days: number) => Promise<void>
  onExplain: (id: number) => Promise<{ ok: boolean; explanation?: string; error?: string; detail?: string }>
}

export function AnomalyCards({ anomalies, loading, onMarkHandled, onMarkExpected, onExplain }: Props) {
  if (loading) {
    return (
      <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
        加载异动中...
      </div>
    )
  }
  if (anomalies.length === 0) {
    return (
      <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-6 flex flex-col items-center gap-1 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
        <Check className="w-5 h-5 text-claude-success" />
        <span>当前没未处理异动 · 大盘平稳</span>
      </div>
    )
  }
  return (
    <div className="space-y-2.5">
      {anomalies.map((a) => (
        <AnomalyItem
          key={a.id}
          a={a}
          onMarkHandled={onMarkHandled}
          onMarkExpected={onMarkExpected}
          onExplain={onExplain}
        />
      ))}
    </div>
  )
}

function AnomalyItem({ a, onMarkHandled, onMarkExpected, onExplain }: {
  a: AnomalyCardType
  onMarkHandled: Props['onMarkHandled']
  onMarkExpected: Props['onMarkExpected']
  onExplain: Props['onExplain']
}) {
  const [busy, setBusy] = useState<'handled' | 'expected' | 'explain' | null>(null)
  const [expectedOpen, setExpectedOpen] = useState(false)
  const [explainText, setExplainText] = useState<string | null>(null)
  const [explainErr, setExplainErr] = useState<string | null>(null)
  const sty = severityStyle(a.severity)
  const Icon = sty.icon
  const stale = isStale(a.as_of)

  const handleHandled = async () => {
    setBusy('handled')
    try { await onMarkHandled(a.id) } finally { setBusy(null) }
  }
  const handleExplain = async () => {
    setBusy('explain')
    setExplainErr(null)
    try {
      const r = await onExplain(a.id)
      if (r.ok) setExplainText(r.explanation || '(空)')
      else setExplainErr(r.detail || r.error || '归因失败')
    } finally { setBusy(null) }
  }

  const deltaTxt = a.delta_pct !== null
    ? `${a.delta_pct > 0 ? '+' : ''}${(a.delta_pct * 100).toFixed(1)}%`
    : null

  return (
    <div
      className={cn(
        'rounded-claude-lg border-l-2 border bg-claude-card dark:bg-claude-cardDark p-3.5',
        sty.bg,
        stale && 'opacity-55',
      )}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={cn('w-4 h-4 shrink-0 mt-0.5', sty.color)} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded', sty.color, 'bg-claude-bg dark:bg-claude-bgDark')}>
              {sty.label}
            </span>
            <span className="text-xs font-medium text-claude-text dark:text-claude-textDark truncate">
              {a.sku_name || a.sku_id}
            </span>
            {a.metric_name && (
              <span className="text-[10px] text-claude-textSoft dark:text-claude-textSoftDark px-1.5 py-0.5 rounded bg-claude-bg dark:bg-claude-bgDark">
                {a.metric_name}
              </span>
            )}
            {deltaTxt && (
              <span className={cn('text-[11px] font-semibold', a.delta_pct! < 0 ? 'text-claude-error' : 'text-claude-success')}>
                {deltaTxt}
              </span>
            )}
            <FreshnessBadge asOf={a.as_of} className="ml-auto" label="快照" />
          </div>

          {a.description && (
            <p className="text-[11.5px] text-claude-textSoft dark:text-claude-textSoftDark mt-1 leading-relaxed">
              {a.description}
            </p>
          )}

          {(a.baseline_value !== null || a.today_value !== null) && (
            <div className="flex items-center gap-3 mt-1.5 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
              {a.baseline_value !== null && <span>基线 {a.baseline_value}</span>}
              {a.today_value !== null && <span>今日 {a.today_value}</span>}
              {a.rule_id && <span>规则 {a.rule_id}</span>}
            </div>
          )}

          {stale && (
            <div className="mt-1.5 text-[10px] text-claude-warning">
              ⚠ 这条异动的数据快照已超 24h，先去跑罗盘 runbook 抓新数据再判断
            </div>
          )}

          {/* 三按钮 */}
          <div className="flex items-center gap-1.5 mt-2.5">
            <button
              type="button"
              onClick={() => setExpectedOpen(true)}
              disabled={busy !== null}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark disabled:opacity-50"
              title="标为预期事件 (登记窗口, 之后同 SKU/指标不再误报)"
            >
              <CalendarClock className="w-3 h-3" />
              这是预期
            </button>
            <button
              type="button"
              onClick={handleHandled}
              disabled={busy !== null}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm bg-claude-success/15 text-claude-success border border-claude-success/30 hover:bg-claude-success/25 disabled:opacity-50"
              title="标已处理"
            >
              {busy === 'handled' ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <Check className="w-3 h-3" strokeWidth={3} />}
              已处理
            </button>
            <button
              type="button"
              onClick={handleExplain}
              disabled={busy !== null}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark disabled:opacity-50"
              title="问 omni 为啥会有这异动"
            >
              {busy === 'explain' ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <HelpCircle className="w-3 h-3" />}
              问原因
            </button>
          </div>

          {/* 归因结果 */}
          {(explainText || explainErr) && (
            <div className={cn(
              'mt-2 p-2.5 rounded-claude-sm text-[11px] leading-relaxed whitespace-pre-wrap',
              explainErr
                ? 'bg-claude-warning/10 text-claude-warning border border-claude-warning/30'
                : 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-text dark:text-claude-textDark border border-claude-borderSoft dark:border-claude-borderSoftDark',
            )}>
              <div className="flex items-start gap-1.5">
                <span className="flex-1">{explainErr || explainText}</span>
                <button
                  type="button"
                  onClick={() => { setExplainText(null); setExplainErr(null) }}
                  className="shrink-0 text-claude-textWeak hover:text-claude-text"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 这是预期 弹窗 */}
      {expectedOpen && (
        <ExpectedDialog
          onCancel={() => setExpectedOpen(false)}
          onConfirm={async (reason, days) => {
            setBusy('expected')
            try {
              await onMarkExpected(a.id, reason, days)
              setExpectedOpen(false)
            } finally { setBusy(null) }
          }}
        />
      )}
    </div>
  )
}

function ExpectedDialog({ onCancel, onConfirm }: {
  onCancel: () => void
  onConfirm: (reason: string, days: number) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [days, setDays] = useState(7)
  const [saving, setSaving] = useState(false)
  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6" onClick={onCancel}>
      <div
        className="w-full max-w-sm rounded-claude-lg bg-claude-card dark:bg-claude-cardDark border border-claude-border dark:border-claude-borderDark shadow-2xl p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h4 className="text-sm font-semibold text-claude-text dark:text-claude-textDark mb-3">
          标为预期事件
        </h4>
        <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
          原因 (如：大促上活动 / 临时缺货 / 改价)
        </label>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="可空"
          className="w-full px-2 py-1.5 text-xs rounded-claude-sm resize-y bg-claude-bg dark:bg-claude-bgDark border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-text dark:text-claude-textDark focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark"
        />
        <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mt-2 mb-1">
          预期窗口天数 (今天起 N 天内不再报这类异动)
        </label>
        <input
          type="number"
          min={0}
          value={days}
          onChange={(e) => setDays(Math.max(0, parseInt(e.target.value) || 0))}
          className="w-24 px-2 py-1 text-xs rounded-claude-sm bg-claude-bg dark:bg-claude-bgDark border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-text dark:text-claude-textDark focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark"
        />
        <div className="flex items-center justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="px-3 py-1.5 text-[11px] rounded-claude-sm text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
          >
            取消
          </button>
          <button
            type="button"
            onClick={async () => { setSaving(true); try { await onConfirm(reason.trim(), days) } finally { setSaving(false) } }}
            disabled={saving}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] rounded-claude-sm font-medium bg-claude-accent dark:bg-claude-accentDark text-white hover:opacity-90 disabled:opacity-50"
          >
            {saving && <Loader2 className="w-3 h-3 animate-spinner-rotate" />}
            确认
          </button>
        </div>
      </div>
    </div>
  )
}
