// src/renderer/components/analysis/FlowEntryChart.tsx
//
// 桌面分析面 BI 2.0 (2026-06-05): 流量入口结构 —— 货架场 vs 内容场 GMV 占比。
//
// mvp_flow_entry_structure: data[].{metricsType, dimension(MALL货架/FEED内容), brandType, value(0-1)}。
// 100% 堆叠柱: x=本店/竞品/行业, 每柱拆 货架 vs 内容 → 一眼看自己内容场是否偏科 vs 同行。
import { useEffect, useMemo, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, LabelList,
} from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS } from '@/lib/metric-format'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}
const BRAND_LABEL: Record<string, string> = {
  BRAND: '本店', COMPETITOR_BRAND: '竞品', INDUSTRY_BRAND: '行业',
}
const DIM = [
  { key: 'MALL', label: '货架场', color: SERIES_COLORS[2] },
  { key: 'FEED', label: '内容场', color: SERIES_COLORS[0] },
]
const pct = (v: number) => (v * 100).toFixed(0) + '%'

export function FlowEntryChart() {
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .dim({ table: 'mvp_flow_entry_structure', latestOnly: true, limit: 60, where: { metrics_type: 'GMV' } })
      .then((r) => { if (alive) setRes(r) })
      .catch(() => { if (alive) setRes(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const rows = res?.rows || []
  const asOf = (rows[0]?.date as string) || null

  // 透视: x=brandType, MALL/FEED 各一列
  const data = useMemo(() => {
    const order = ['BRAND', 'COMPETITOR_BRAND', 'INDUSTRY_BRAND']
    const byBrand = new Map<string, { name: string; MALL: number; FEED: number }>()
    for (const r of rows) {
      const bt = String(r.brand_type ?? '')
      const dim = String(r.dimension ?? '')
      if (!BRAND_LABEL[bt] || (dim !== 'MALL' && dim !== 'FEED')) continue
      let row = byBrand.get(bt)
      if (!row) { row = { name: BRAND_LABEL[bt], MALL: 0, FEED: 0 }; byBrand.set(bt, row) }
      row[dim as 'MALL' | 'FEED'] = num(r.value)
    }
    return order.filter((b) => byBrand.has(b)).map((b) => byBrand.get(b)!)
  }, [rows])

  return (
    <ChartCard title="流量入口结构" subtitle="货架场 vs 内容场 GMV 占比 · 本店 vs 同行" asOf={asOf}>
      {loading && !res ? (
        <div className="h-56 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : data.length === 0 ? (
        <div className="h-56 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无流量入口数据（落库后刷新）</div>
      ) : (
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" stackOffset="expand" margin={{ top: 4, right: 16, bottom: 4, left: 4 }}>
              <XAxis type="number" tickFormatter={pct} tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" domain={[0, 1]} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#7a7a7a' }} stroke="#d8d4cc" width={48} />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                formatter={(v, n) => [pct(num(v)), DIM.find((d) => d.key === n)?.label || String(n)]}
              />
              <Legend formatter={(v) => DIM.find((d) => d.key === v)?.label || v} wrapperStyle={{ fontSize: 10 }} />
              {DIM.map((d) => (
                <Bar key={d.key} dataKey={d.key} stackId="a" fill={d.color} isAnimationActive={false}>
                  <LabelList dataKey={d.key} position="center"
                    formatter={(label) => { const n = num(label); return n >= 0.12 ? pct(n) : '' }}
                    style={{ fontSize: 10, fill: '#fff' }} />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  )
}
