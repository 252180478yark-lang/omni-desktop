// src/renderer/components/analysis/TrendChart.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 趋势线 (recharts), 单指标 + 同比/环比/同行基准叠加.
//
// 跟着全局 range/filter 走. metric 可外部指定 (KPI 卡点了哪个). 默认带环比+同比线,
// 老板可勾选叠加同行基准线 (with_benchmark). 包 ChartCard 支持放大/折叠.
import { useEffect, useState, useMemo } from 'react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import type { MetricTrend } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from './ChartCard'
import { fmtMetric, SERIES_COLORS } from '@/lib/metric-format'
import { cn } from '@/lib/cn'

interface Props {
  metric: string
  title?: string
}

export function TrendChart({ metric, title }: Props) {
  const { queryArg, depKey } = useAnalyticsControls()
  const [trend, setTrend] = useState<MetricTrend | null>(null)
  const [loading, setLoading] = useState(true)
  const [showBenchmark, setShowBenchmark] = useState(false)
  const [showCompare, setShowCompare] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .metricSeries({ ...queryArg, metric_names: [metric], with_compare: showCompare, with_benchmark: showBenchmark })
      .then((r) => { if (alive) setTrend(r.trends?.[0] || null) })
      .catch(() => { if (alive) setTrend(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [depKey, metric, showBenchmark, showCompare, queryArg])

  const unit = trend?.unit || ''
  const hasBenchmark = useMemo(
    () => !!trend?.points.some((p) => p.industry_avg != null || p.industry_top != null),
    [trend],
  )

  const right = (
    <div className="flex items-center gap-1">
      <ToggleChip active={showCompare} onClick={() => setShowCompare((v) => !v)} label="同环比" />
      <ToggleChip active={showBenchmark} onClick={() => setShowBenchmark((v) => !v)} label="同行基准" />
    </div>
  )

  return (
    <ChartCard
      title={title || trend?.label || metric}
      subtitle="趋势"
      asOf={trend?.as_of ?? null}
      headerRight={right}
    >
      {loading && !trend ? (
        <div className="h-56 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : !trend || trend.points.every((p) => p.value == null) ? (
        <div className="h-56 flex flex-col items-center justify-center gap-1 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
          <span>当前筛选下暂无数据</span>
          <span className="text-[10px]">换个时间窗 / 维度, 或先跑罗盘 runbook</span>
        </div>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trend.points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e8e6e1" strokeOpacity={0.5} />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#7a7a7a' }} tickFormatter={(d: string) => String(d).slice(5)} stroke="#a3a3a3" />
              <YAxis tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" width={52} tickFormatter={(v: number) => unit === '%' ? (v * 100).toFixed(0) + '%' : String(v)} />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                labelFormatter={(d) => `日期 ${d}`}
                formatter={(v, name) => [fmtMetric(v as number, unit), String(name)]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line name="本期" type="monotone" dataKey="value" stroke={SERIES_COLORS[0]} strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} connectNulls />
              {showCompare && (
                <Line name="环比(上期)" type="monotone" dataKey="prev" stroke={SERIES_COLORS[2]} strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls />
              )}
              {showCompare && (
                <Line name="同比(去年)" type="monotone" dataKey="yoy" stroke={SERIES_COLORS[4]} strokeWidth={1.5} strokeDasharray="2 2" dot={false} connectNulls />
              )}
              {showBenchmark && hasBenchmark && (
                <Line name="同行均值" type="monotone" dataKey="industry_avg" stroke={SERIES_COLORS[1]} strokeWidth={1.5} dot={false} connectNulls />
              )}
              {showBenchmark && hasBenchmark && (
                <Line name="同行TOP" type="monotone" dataKey="industry_top" stroke={SERIES_COLORS[3]} strokeWidth={1.5} strokeDasharray="5 2" dot={false} connectNulls />
              )}
            </LineChart>
          </ResponsiveContainer>
          {showBenchmark && !hasBenchmark && (
            <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark text-center -mt-2">该指标暂无同行标杆数据</div>
          )}
        </div>
      )}
    </ChartCard>
  )
}

function ToggleChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'px-1.5 py-0.5 rounded-full text-[10px] border transition-colors',
        active
          ? 'bg-claude-accent text-white border-transparent'
          : 'bg-claude-bg dark:bg-claude-bgDark border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark',
      )}
    >
      {label}
    </button>
  )
}
