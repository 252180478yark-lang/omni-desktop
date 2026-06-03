// src/renderer/components/analysis/RankChart.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 商品排行榜 (操盘手面货品结构).
// 横向条形榜 (recharts BarChart layout=vertical), 跟全局 range/filter 走.
import { useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell,
} from 'recharts'
import type { RankRow } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from './ChartCard'
import { fmtMetric, SERIES_COLORS } from '@/lib/metric-format'

const RANK_METRICS = [
  { m: 'gmv_paid', label: '支付金额', unit: '元' },
  { m: 'product_click_uv', label: '点击人数', unit: '人' },
  { m: 'buyer_count', label: '买家数', unit: '人' },
]

export function RankChart() {
  const { queryArg, depKey } = useAnalyticsControls()
  const [metric, setMetric] = useState('gmv_paid')
  const [rows, setRows] = useState<RankRow[]>([])
  const [asOf, setAsOf] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const unit = RANK_METRICS.find((r) => r.m === metric)?.unit || ''

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .rank({ ...queryArg, metric_name: metric, top_n: 15 })
      .then((r) => { if (alive) { setRows(r.rows || []); setAsOf(r.as_of) } })
      .catch(() => { if (alive) setRows([]) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [depKey, metric, queryArg])

  const data = rows.map((r) => ({
    name: (r.sku_name || r.sku_id).slice(0, 12),
    full: r.sku_name || r.sku_id,
    value: r.value,
    share: r.share,
  }))

  const right = (
    <select
      value={metric}
      onChange={(e) => setMetric(e.target.value)}
      className="px-1.5 py-0.5 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
    >
      {RANK_METRICS.map((d) => <option key={d.m} value={d.m}>{d.label}</option>)}
    </select>
  )

  // 明细表 (展开): 完整名 + 值 + 占比
  const detail = (
    <div className="max-h-48 overflow-auto">
      <table className="w-full text-[11px]">
        <thead className="text-claude-textWeak dark:text-claude-textWeakDark">
          <tr className="text-left">
            <th className="font-normal py-1">#</th>
            <th className="font-normal py-1">SKU</th>
            <th className="font-normal py-1 text-right">值</th>
            <th className="font-normal py-1 text-right">占比</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.sku_id} className="border-t border-claude-borderSoft/50 dark:border-claude-borderSoftDark/50">
              <td className="py-1 text-claude-textWeak">{i + 1}</td>
              <td className="py-1 text-claude-text dark:text-claude-textDark truncate max-w-[200px]" title={r.sku_name || r.sku_id}>{r.sku_name || r.sku_id}</td>
              <td className="py-1 text-right tabular-nums">{fmtMetric(r.value, unit)}</td>
              <td className="py-1 text-right text-claude-textWeak">{(r.share * 100).toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <ChartCard
      title="商品榜"
      subtitle="货品结构 · TOP 15"
      asOf={asOf}
      headerRight={right}
      detail={rows.length > 0 ? detail : undefined}
      detailLabel="看明细表"
    >
      {loading && rows.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : rows.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">当前筛选下暂无商品数据</div>
      ) : (
        <div style={{ height: Math.max(180, data.length * 26) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }}>
              <XAxis type="number" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" tickFormatter={(v: number) => fmtMetric(v, unit)} />
              <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" width={88} />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                formatter={(v) => [fmtMetric(v as number, unit), '']}
                labelFormatter={(_l, payload) => (payload?.[0]?.payload?.full as string) || ''}
              />
              <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                {data.map((_d, i) => <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  )
}
