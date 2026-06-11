// src/renderer/components/AnalysisView.tsx
//
// 桌面分析面 2.0 — 强可视化原生 BI (蓝图 §6 看见+决策, 2026-06-03).
//
// MVP (globalHealth/anomalies/drilldown/proposals) 之上**大升级**:
//   - 全局控件: 时间窗 + 维度筛选 (GlobalControls + useAnalyticsControls)
//   - 两面 tab: 老板面 (经营/趋势/问题) + 操盘手面 (人群/产品/价格/变化), 模式隔离
//   - 全套图型: 单值卡 / 趋势线 / 漏斗 / 排行 / 占比 / 对比 / 明细表
//   - 同行对标 / 下钻无极限 / 数据新鲜度角标 / AI 综合分析
//
// 取数走 window.api.analytics.* (IPC → pg 直查 + KE REST). 全 fail-open.
// 异动/改进建议沿用 MVP 的 IPC, 在老板面"问题" tab 展示.
import { useState, useEffect, useCallback } from 'react'
import { BarChart3, RefreshCw, X, CloudDownload } from 'lucide-react'
import { GlobalControls } from './analysis/GlobalControls'
import { NlQueryBar } from './analysis/NlQueryBar'
import { BossPanel } from './analysis/BossPanel'
import { OperatorPanel } from './analysis/OperatorPanel'
import { ContentEffectPanel } from './analysis/ContentEffectPanel'
import { EconPanel } from './analysis/econ/EconPanel'
import { AnalyticsControlsProvider, useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import type {
  AnalyticsAnomaliesResult, AnalyticsProposalsResult, AnomalyCard, ProposalCard,
} from '@shared/types'
import { cn } from '@/lib/cn'

interface Props {
  onClose: () => void
}

type Face = 'boss' | 'operator' | 'content' | 'econ'

const FACE_LABELS: Record<Face, string> = {
  boss: '老板面',
  operator: '操盘手面',
  content: '内容面',
  econ: '经济账',
}

export function AnalysisView({ onClose }: Props) {
  return (
    <AnalyticsControlsProvider>
      <AnalysisViewInner onClose={onClose} />
    </AnalyticsControlsProvider>
  )
}

function AnalysisViewInner({ onClose }: Props) {
  const { bumpRefresh } = useAnalyticsControls()
  const [face, setFace] = useState<Face>('boss')
  const [anomalies, setAnomalies] = useState<AnalyticsAnomaliesResult | null>(null)
  const [proposals, setProposals] = useState<AnalyticsProposalsResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshTick, setRefreshTick] = useState(0)

  // 异动 + 改进建议 (跟全局 range 无关, 是处置队列; 老板面"问题" tab 用)
  const loadQueue = useCallback(async () => {
    setLoading(true)
    try {
      const [a, p] = await Promise.all([
        window.api.analytics.anomalies({ limit: 30 }),
        window.api.analytics.proposals({ limit: 50 }),
      ])
      setAnomalies(a)
      setProposals(p)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadQueue() }, [loadQueue, refreshTick])

  const removeAnomaly = (id: number) =>
    setAnomalies((prev) => prev ? { ...prev, anomalies: prev.anomalies.filter((x) => x.id !== id) } : prev)

  const onMarkHandled = useCallback(async (id: number) => {
    const r = await window.api.analytics.markHandled({ id })
    if (r.ok) removeAnomaly(id)
    else alert(`标已处理失败：${r.error || '未知'}`)
  }, [])
  const onMarkExpected = useCallback(async (id: number, reason: string, days: number) => {
    const r = await window.api.analytics.markExpected({ id, reason, days })
    if (r.ok) removeAnomaly(id)
    else alert(`标预期失败：${r.error || '未知'}`)
  }, [])
  const onExplain = useCallback(async (id: number) => window.api.analytics.explainAnomaly({ id }), [])
  const onResolve = useCallback(async (id: string, action: 'accept' | 'ignore' | 'snooze', snoozeDays?: number) => {
    const r = await window.api.analytics.resolveProposal({ id, action, snooze_days: snoozeDays })
    if (r.ok) {
      setProposals((prev) => prev ? { ...prev, proposals: prev.proposals.filter((x) => x.id !== id) } : prev)
    } else {
      alert(`拍板失败：${r.error || '未知'}`)
    }
  }, [])

  // 重爬数据: 触发 scout 实时取数→落库 (约1-3分钟), 跑完自动刷全部图表
  const [ingesting, setIngesting] = useState(false)
  const [ingestMsg, setIngestMsg] = useState<string | null>(null)
  const onIngest = useCallback(async () => {
    if (ingesting) return
    setIngesting(true)
    setIngestMsg(null)
    try {
      const r = await window.api.analytics.ingestNow()
      if (r.ok) {
        const authErr = (r.fetch_errors || []).length
        setIngestMsg(`已重爬落库 ${r.date || ''}：指标 ${r.metric_rows_written ?? 0} 行 · 商品 ${r.product_rows_written ?? 0} 行${r.sku_synced != null ? ` · SKU 同步 ${r.sku_synced}` : ''}${authErr ? ` · ${authErr} 个端点失败（可能要重登平台）` : ''}`)
        setRefreshTick((t) => t + 1)
        bumpRefresh()
      } else {
        setIngestMsg(r.error === 'scout_unreachable' ? 'scout 服务不可达（容器没起？）' : `重爬失败：${r.detail || r.error}`)
      }
    } finally {
      setIngesting(false)
    }
  }, [ingesting, bumpRefresh])

  const anomalyList: AnomalyCard[] = anomalies?.anomalies || []
  const proposalList: ProposalCard[] = proposals?.proposals || []

  return (
    <div className="h-full flex flex-col bg-claude-bgSoft dark:bg-claude-bgSoftDark min-w-0">
      {/* header: 两面 tab + 刷新/关 */}
      <div className="h-12 shrink-0 px-4 flex items-center gap-3 border-b border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark">
        <BarChart3 className="w-4 h-4 text-claude-accent dark:text-claude-accentDark" />
        <h2 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">分析</h2>
        {/* 两面切换 */}
        <div className="inline-flex rounded-claude-md bg-claude-bgSoft dark:bg-claude-bgSoftDark p-0.5 ml-1">
          {(['boss', 'operator', 'content', 'econ'] as Face[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFace(f)}
              className={cn(
                'px-3 py-1 text-[12px] rounded transition-colors',
                face === f
                  ? 'bg-claude-card dark:bg-claude-cardDark text-claude-text dark:text-claude-textDark shadow-sm font-medium'
                  : 'text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark',
              )}
            >
              {FACE_LABELS[f]}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {ingestMsg && (
            <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark max-w-[360px] truncate" title={ingestMsg}>{ingestMsg}</span>
          )}
          <button
            type="button"
            onClick={() => { void onIngest() }}
            disabled={ingesting}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark disabled:opacity-50"
            title="先同步 SKU(价格/状态) 再去罗盘/云图/抖店抓一遍落库（约 2-4 分钟）。注意: 趋势序列是平台 T+1 口径, 最新点恒为昨天"
          >
            <CloudDownload className={cn('w-3.5 h-3.5', ingesting && 'animate-claude-pulse')} />
            {ingesting ? '重爬中…' : '重爬数据'}
          </button>
          <button
            type="button"
            onClick={() => { setRefreshTick((t) => t + 1); bumpRefresh() }}
            className="p-1.5 rounded-md text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
            title="刷新（队列+图表）"
          >
            <RefreshCw className={cn('w-4 h-4', loading && 'animate-spinner-rotate')} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
            title="回对话"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 全局控件 (时间窗 + 维度筛选) */}
      <GlobalControls />

      {/* 口语问数细条 (全 face 常驻) */}
      <NlQueryBar />

      {/* body: 当前面板 */}
      <div className="flex-1 overflow-y-auto p-4">
        {face === 'boss' ? (
          <BossPanel
            anomalies={anomalyList}
            anomaliesLoading={loading && !anomalies}
            proposals={proposalList}
            proposalsLoading={loading && !proposals}
            onMarkHandled={onMarkHandled}
            onMarkExpected={onMarkExpected}
            onExplain={onExplain}
            onResolve={onResolve}
          />
        ) : face === 'operator' ? (
          <OperatorPanel />
        ) : face === 'content' ? (
          <ContentEffectPanel />
        ) : (
          <EconPanel />
        )}
      </div>
    </div>
  )
}
