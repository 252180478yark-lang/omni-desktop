// src/renderer/components/analysis/KpiGrid.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): KPI 单值卡网格 (老板面经营状况核心).
//
// 每张卡: 大数值 + 环比/同比涨跌 + 同行分位条. 点卡片 → onDrill 展开该指标日序列.
// 同行对标读 MetricKpi.percentile/industry_avg/industry_top (后端从 mvp_industry_benchmark).
import { useEffect, useState } from 'react'
import type { MetricKpi } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { fmtMetric, fmtPct, fmtPercentile, deltaColor, deltaArrow } from '@/lib/metric-format'
import { cn } from '@/lib/cn'

interface Props {
  metrics: string[]
  // 点卡片下钻该指标 (父级把它喂给趋势图)
  onPick?: (metric: string) => void
  activeMetric?: string
}

export function KpiGrid({ metrics, onPick, activeMetric }: Props) {
  const { queryArg, depKey } = useAnalyticsControls()
  const [kpis, setKpis] = useState<MetricKpi[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .kpiSnapshot({ ...queryArg, metric_names: metrics })
      .then((r) => {
        if (!alive) return
        setKpis(r.kpis || [])
        setErr(r.ok ? null : (r.error || '加载失败'))
      })
      .catch((e) => { if (alive) setErr((e as Error).message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // depKey 把 range+filter 变化串进来; metrics 固定数组
  }, [depKey, metrics, queryArg])

  if (loading && kpis.length === 0) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        {metrics.map((m) => (
          <div key={m} className="h-[104px] rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark animate-pulse" />
        ))}
      </div>
    )
  }

  return (
    <div>
      {err && (
        <div className="mb-2 text-[11px] text-claude-warning">{err}</div>
      )}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <KpiCard key={k.metric_name} kpi={k} active={activeMetric === k.metric_name} onClick={() => onPick?.(k.metric_name)} />
        ))}
      </div>
    </div>
  )
}

function KpiCard({ kpi, active, onClick }: { kpi: MetricKpi; active?: boolean; onClick?: () => void }) {
  const pctText = fmtPercentile(kpi.percentile)
  // 分位条宽度 (没分位/越界时不显 — benchmark.percentile 列实测含"排名变动"负值)
  const pctValid = kpi.percentile != null && kpi.percentile >= 0 && kpi.percentile <= 1
  const pctWidth = pctValid ? Math.max(2, Math.min(100, kpi.percentile! * 100)) : null
  // sum 型指标: benchmark 是逐日同行均值, 与窗口累计不可比 → 双方都换算成"日均"再并排
  const isSum = kpi.agg === 'sum'
  const ownDaily = isSum && kpi.value != null && (kpi.covered_days ?? 0) > 0
    ? kpi.value / kpi.covered_days!
    : null
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'text-left rounded-claude-lg border bg-claude-card dark:bg-claude-cardDark p-3 transition-colors',
        active
          ? 'border-claude-accent ring-1 ring-claude-accent/30'
          : 'border-claude-border dark:border-claude-borderDark hover:border-claude-accent/50',
      )}
    >
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark truncate">{kpi.label}</span>
        {kpi.industry_rank != null && (
          <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark shrink-0">行业第 {kpi.industry_rank} 名</span>
        )}
      </div>
      <div className="mt-1 text-xl font-semibold text-claude-text dark:text-claude-textDark tabular-nums">
        {fmtMetric(kpi.value, kpi.unit)}
      </div>
      {/* 环比 / 同比 + 覆盖天数 (sum 型窗口有历史缺口时数值会偏低, 黄字提醒) */}
      <div className="mt-1 flex items-center gap-2.5 text-[11px]">
        <span className={cn('inline-flex items-center gap-0.5', deltaColor(kpi.mom_pct, kpi.lower_is_better))} title="环比上一周期">
          环 {deltaArrow(kpi.mom_pct)} {fmtPct(kpi.mom_pct)}
        </span>
        <span className={cn('inline-flex items-center gap-0.5', deltaColor(kpi.yoy_pct, kpi.lower_is_better))} title="同比去年同期">
          同 {deltaArrow(kpi.yoy_pct)} {fmtPct(kpi.yoy_pct)}
        </span>
        {isSum && kpi.covered_days != null && (
          <span
            className="text-[10px] text-claude-warning"
            title="窗口内实际有数据的天数。不足窗口长度说明历史有缺口（如罗盘只允许回看约14天，早期未抓到的日子补不回来），累计值会偏低。"
          >
            覆盖 {kpi.covered_days} 天
          </span>
        )}
      </div>
      {/* 同行分位条 */}
      {pctWidth != null ? (
        <div className="mt-2">
          <div className="h-1 rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden">
            <div className="h-full rounded-full bg-claude-accent" style={{ width: `${pctWidth}%` }} />
          </div>
          <div className="mt-0.5 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
            {pctText}
            {kpi.industry_avg != null && (
              isSum
                ? <span> · 同行日均 {fmtMetric(kpi.industry_avg, kpi.unit)}{ownDaily != null && <> · 自家日均 {fmtMetric(ownDaily, kpi.unit)}</>}</span>
                : <span> · 同行均 {fmtMetric(kpi.industry_avg, kpi.unit)}</span>
            )}
          </div>
        </div>
      ) : kpi.industry_avg != null ? (
        <div className="mt-2 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
          {isSum
            ? <>同行日均 {fmtMetric(kpi.industry_avg, kpi.unit)}{ownDaily != null && <> · 自家日均 {fmtMetric(ownDaily, kpi.unit)}</>}</>
            : <>同行均 {fmtMetric(kpi.industry_avg, kpi.unit)}</>}
        </div>
      ) : null}
    </button>
  )
}
