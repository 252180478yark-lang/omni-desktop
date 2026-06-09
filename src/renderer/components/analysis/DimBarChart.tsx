// src/renderer/components/analysis/DimBarChart.tsx
//
// 桌面分析面 BI 2.0 (2026-06-04): 通用维表【排行条形图】。
//
// 把数据全景里大量"榜单型"维表 (达人/直播间/搜索词/品牌词/行业达人…) 从纯表格
// 升级成横向排行柱: 数值直标在柱上(不用悬停)、TOP N、点"看明细"展开原表。
// 一个组件靠 labelKey/valueKey 配置覆盖 6+ 张表, 跟现有 ChartCard 壳一致。
import { useEffect, useMemo, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LabelList,
} from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}
type Kind = 'amount' | 'int' | 'rate'
const fmtVal = (v: number, kind: Kind): string => {
  if (kind === 'rate') return (v * 100).toFixed(1) + '%'
  if (kind === 'amount') return '¥' + fmtNum(v)
  return fmtNum(v)
}

export interface DimBarChartProps {
  table: string
  title: string
  hint?: string
  where?: Record<string, string | number>
  labelKey: string                 // 类目列 (达人名/关键词/商品名…)
  valueKey: string                 // 柱高列
  valueKind?: Kind
  asOfKey?: string                 // 取 as_of 的日期列
  subKey?: string                  // 副指标 (明细里展示)
  subLabel?: string
  subKind?: Kind
  topN?: number
  color?: string
}

export function DimBarChart({
  table, title, hint, where, labelKey, valueKey, valueKind = 'int',
  asOfKey = 'date', subKey, subLabel, subKind = 'int', topN = 12, color,
}: DimBarChartProps) {
  const { range } = useAnalyticsControls()
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    // 跟全局时间窗联动：取"截至所选时段末的最新一日"快照（不再硬编今天，消除"选30天仍显今天"的口径误导）。
    window.api.analytics
      .dim({ table, range, limit: 200, where })
      .then((r) => { if (alive) setRes(r) })
      .catch(() => { if (alive) setRes(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, JSON.stringify(where), JSON.stringify(range)])

  const rows = res?.rows || []
  const asOf = (rows[0]?.[asOfKey] as string) || null

  const data = useMemo(() => rows
    .map((r) => ({
      name: String(r[labelKey] ?? '—'),
      short: String(r[labelKey] ?? '—').slice(0, 12),
      value: num(r[valueKey]),
      sub: subKey ? num(r[subKey]) : null,
    }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, topN), [rows, labelKey, valueKey, subKey, topN])

  const barColor = color || SERIES_COLORS[2]

  const detail = (
    <div className="max-h-56 overflow-auto">
      <table className="w-full text-[11px]">
        <thead className="text-claude-textWeak dark:text-claude-textWeakDark">
          <tr className="text-left">
            <th className="font-normal py-1">#</th>
            <th className="font-normal py-1">{title.replace(/榜|图$/, '')}</th>
            <th className="font-normal py-1 text-right">{valueLabelOf(valueKind)}</th>
            {subKey && <th className="font-normal py-1 text-right">{subLabel || '副'}</th>}
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={i} className="border-t border-claude-borderSoft/50 dark:border-claude-borderSoftDark/50">
              <td className="py-1 text-claude-textWeak">{i + 1}</td>
              <td className="py-1 text-claude-text dark:text-claude-textDark truncate max-w-[200px]" title={d.name}>{d.name}</td>
              <td className="py-1 text-right tabular-nums">{fmtVal(d.value, valueKind)}</td>
              {subKey && <td className="py-1 text-right tabular-nums text-claude-textWeak">{d.sub != null ? fmtVal(d.sub, subKind) : '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <ChartCard title={title} subtitle={hint ? hint + ' · 截至所选时段最新一日' : '截至所选时段最新一日榜单'} asOf={asOf} detail={data.length > 0 ? detail : undefined} detailLabel="看明细表">
      {loading && !res ? (
        <div className="h-56 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : data.length === 0 ? (
        <div className="h-56 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据（落库后刷新）</div>
      ) : (
        <div style={{ height: Math.max(160, data.length * 24) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 2, right: 52, bottom: 2, left: 2 }}>
              <XAxis type="number" hide tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="short" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" width={86} interval={0} />
              <Tooltip
                contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                formatter={(v) => [fmtVal(v as number, valueKind), valueLabelOf(valueKind)]}
                labelFormatter={(_l, p) => (p?.[0]?.payload?.name as string) || ''}
              />
              <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {data.map((_d, i) => <Cell key={i} fill={i === 0 ? SERIES_COLORS[0] : barColor} fillOpacity={i === 0 ? 1 : 0.78} />)}
                <LabelList dataKey="value" position="right" formatter={(label) => fmtVal(num(label), valueKind)}
                  style={{ fontSize: 10, fill: '#7a7a7a' }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  )
}

function valueLabelOf(kind: Kind): string {
  return kind === 'amount' ? '金额' : kind === 'rate' ? '占比' : '数值'
}
