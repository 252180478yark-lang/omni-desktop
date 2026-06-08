// src/renderer/components/analysis/CrowdTrendLines.tsx
//
// 桌面分析面 BI 2.0 (2026-06-04): 人群资产【本店 vs 同行】30 天趋势 多折线。
//
// mvp_crowd_asset_trend 从表格升级成折线: x=日期, 每条线一个口径(本店/竞品/行业均/头部20)。
// 用 asset_percent(0-1 资产占比)而非 cnt —— 本店万级 vs 同行百万级量纲不可混, 占比才可比。
import { useEffect, useMemo, useState } from 'react'
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS } from '@/lib/metric-format'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}
const SCOPES = [
  { key: 'self', label: '本店' },
  { key: 'compete', label: '竞品' },
  { key: 'avg', label: '行业均' },
  { key: 'top20', label: '头部20' },
]
const mmdd = (d: string): string => (d && d.length >= 10 ? d.slice(5, 10) : d)

export function CrowdTrendLines() {
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .dim({ table: 'mvp_crowd_asset_trend', latestOnly: false, limit: 400 })
      .then((r) => { if (alive) setRes(r) })
      .catch(() => { if (alive) setRes(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const rows = res?.rows || []
  const crowdName = (rows[0]?.crowd_name as string) || ''

  // 透视: x=date, 每 scope 一列 asset_percent
  const { data, asOf } = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string>>()
    let maxD = ''
    for (const r of rows) {
      const d = String(r.date ?? '').slice(0, 10)
      if (!d) continue
      if (d > maxD) maxD = d
      const scope = String(r.scope ?? '')
      if (!SCOPES.some((s) => s.key === scope)) continue
      let row = byDate.get(d)
      if (!row) { row = { date: mmdd(d) }; byDate.set(d, row) }
      row[scope] = num(r.asset_percent)
    }
    const arr = Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([, v]) => v)
    return { data: arr, asOf: maxD || null }
  }, [rows])

  return (
    <ChartCard title="人群资产趋势" subtitle={`${crowdName || '核心人群'} · 本店 vs 同行 · 资产占比`} asOf={asOf}>
      {loading && !res ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : data.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无人群趋势数据（落库后刷新）</div>
      ) : (
        <div style={{ height: 280 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" minTickGap={24} />
              <YAxis tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" width={44}
                tickFormatter={(v: number) => (v * 100).toFixed(1) + '%'} />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                formatter={(v, n) => [(num(v) * 100).toFixed(2) + '%', SCOPES.find((s) => s.key === n)?.label || String(n)]}
              />
              <Legend formatter={(v) => SCOPES.find((s) => s.key === v)?.label || v} wrapperStyle={{ fontSize: 10 }} />
              {SCOPES.map((s, i) => (
                <Line key={s.key} type="monotone" dataKey={s.key} stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                  strokeWidth={s.key === 'self' ? 2.4 : 1.4} dot={false} isAnimationActive={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  )
}
