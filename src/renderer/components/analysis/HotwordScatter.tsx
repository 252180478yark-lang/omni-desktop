// src/renderer/components/analysis/HotwordScatter.tsx
//
// 桌面分析面 BI 2.0 (2026-06-04): 实时热词【机会象限】散点。
//
// mvp_realtime_hotword 从表格升级成散点: x=搜索热度(search_index), y=机会分(opportunity_score)。
// 右上象限(高热度+高机会)= 最该抢的词。中位线分四象限, TOP 词直接标名。
import { useEffect, useMemo, useState } from 'react'
import {
  ScatterChart, Scatter, XAxis, YAxis, ZAxis, Tooltip, ResponsiveContainer, ReferenceLine, Cell, LabelList,
} from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}
const median = (xs: number[]): number => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function HotwordScatter() {
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .dim({ table: 'mvp_realtime_hotword', latestOnly: true, limit: 60 })
      .then((r) => { if (alive) setRes(r) })
      .catch(() => { if (alive) setRes(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const rows = res?.rows || []
  const asOf = (rows[0]?.date as string) || null

  const { data, mx, my } = useMemo(() => {
    const d = rows
      .map((r) => ({
        name: String(r.keyword ?? '—'),
        x: num(r.search_index),
        y: num(r.opportunity_score),
        rank: num(r.rank),
      }))
      .filter((p) => p.x > 0 || p.y > 0)
    return { data: d, mx: median(d.map((p) => p.x)), my: median(d.map((p) => p.y)) }
  }, [rows])

  // 右上象限(高热+高机会)标名, 其余只标 TOP6
  const hot = (p: { x: number; y: number; rank: number }) => p.x >= mx && p.y >= my

  return (
    <ChartCard title="实时热词机会象限" subtitle="x=搜索热度 · y=机会分 · 右上=该抢" asOf={asOf}>
      {loading && !res ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : data.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无热词数据（落库后刷新）</div>
      ) : (
        <div style={{ height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 12, right: 16, bottom: 16, left: 0 }}>
              <XAxis type="number" dataKey="x" name="搜索热度" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc"
                tickFormatter={(v: number) => fmtNum(v)} label={{ value: '搜索热度 →', position: 'insideBottomRight', fontSize: 10, fill: '#9a9a9a' }} />
              <YAxis type="number" dataKey="y" name="机会分" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" width={36}
                label={{ value: '机会分 →', angle: -90, position: 'insideLeft', fontSize: 10, fill: '#9a9a9a' }} />
              <ZAxis range={[40, 40]} />
              <ReferenceLine x={mx} stroke="#d8d4cc" strokeDasharray="3 3" />
              <ReferenceLine y={my} stroke="#d8d4cc" strokeDasharray="3 3" />
              <Tooltip
                cursor={{ strokeDasharray: '3 3' }}
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                formatter={(v, n) => [fmtNum(v as number), n === 'x' ? '搜索热度' : '机会分']}
                labelFormatter={(_l, p) => (p?.[0]?.payload?.name as string) || ''}
              />
              <Scatter data={data} isAnimationActive={false}>
                {data.map((p, i) => (
                  <Cell key={i} fill={hot(p) ? SERIES_COLORS[0] : SERIES_COLORS[2]} fillOpacity={hot(p) ? 0.95 : 0.5} />
                ))}
                <LabelList dataKey="name" position="top"
                  formatter={(label) => { const s = String(label ?? ''); return s.length > 6 ? s.slice(0, 6) : s }}
                  style={{ fontSize: 9, fill: '#8a8a8a' }} />
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  )
}
