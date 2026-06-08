// src/renderer/components/analysis/PriceBandChart.tsx
//
// 桌面分析面 BI 2.0 炫图 (2026-06-04): 价格带直方图 (操盘手面价格).
//
// 数据源: mvp_industry_bestseller.display_price —— 行业榜竞品 SPU 的真实展示价
//   (云图 bestsellingproduct, 已是元禁÷100)。把竞品按价位分桶 → 直方图,
//   回答"同行都把货定在哪个价格带"。
// 口径诚实: mvp_price_band_product 的 band_label 实际恒 '_ALL_' 且其 gmv_* 是脱敏
//   GMV 区间 (非单价), 不能拿来画价格带; display_price 才是干净的单价信号。
import { useEffect, useMemo, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, ReferenceLine,
} from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : NaN
}

// 竞品榜三态: 畅销 / 新品 / 常规
const DIMENSIONS = [
  { key: 'BEST_SELLING_PRODUCT', label: '畅销品' },
  { key: 'NEW_ARRIVAL_PRODUCT', label: '新品' },
  { key: 'NORMAL_PRODUCT', label: '常规品' },
]

// 选一个"好看"的分桶宽度, 让柱子数落在 ~6-10 根之间.
function niceWidth(basis: number): number {
  const target = basis / 8
  const candidates = [5, 10, 20, 25, 50, 100, 200, 500, 1000]
  for (const c of candidates) if (c >= target) return c
  return candidates[candidates.length - 1]
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.floor(p * sorted.length))
  return sorted[idx]
}

interface Band { label: string; lo: number; hi: number; count: number }

// 直方图分桶: 桶宽按 p90 定 (避免少数高价礼盒把主体价位压成一根柱),
// 高于 topEdge 的尾部统一进溢出桶 ≥X, 主体分布才看得清。
function buildBands(prices: number[]): Band[] {
  if (prices.length === 0) return []
  const sorted = [...prices].sort((a, b) => a - b)
  const maxP = sorted[sorted.length - 1]
  const basis = Math.max(percentile(sorted, 0.9), sorted[0] + 1)
  const w = niceWidth(basis)
  const topEdge = Math.max(w, Math.ceil(basis / w) * w)
  const bands: Band[] = []
  for (let lo = 0; lo < topEdge; lo += w) {
    bands.push({ label: `${lo}-${lo + w}`, lo, hi: lo + w, count: 0 })
  }
  if (maxP >= topEdge) bands.push({ label: `≥${topEdge}`, lo: topEdge, hi: Infinity, count: 0 })
  for (const p of prices) {
    let idx = Math.floor(p / w)
    if (idx >= bands.length) idx = bands.length - 1  // 落溢出桶/最后一桶
    if (idx < 0) idx = 0
    bands[idx].count += 1
  }
  // 去掉首尾全空桶, 中间空桶保留 (直方图形态需要)
  let start = 0
  let end = bands.length - 1
  while (start < end && bands[start].count === 0) start++
  while (end > start && bands[end].count === 0) end--
  return bands.slice(start, end + 1)
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null
  const s = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export function PriceBandChart() {
  const [dimension, setDimension] = useState('BEST_SELLING_PRODUCT')
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .dim({ table: 'mvp_industry_bestseller', latestOnly: true, limit: 500, where: { dimension } })
      .then((r) => { if (alive) setRes(r) })
      .catch(() => { if (alive) setRes(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [dimension])

  const rows = res?.rows || []
  const prices = useMemo(
    () => rows.map((r) => num(r.display_price)).filter((n) => Number.isFinite(n) && n > 0),
    [rows],
  )
  const bands = useMemo(() => buildBands(prices), [prices])
  const med = useMemo(() => median(prices), [prices])
  const asOf = (rows[0]?.snapshot_date as string) || null

  // 中位价落在哪根柱 (画参考线)
  const medBand = med != null ? bands.find((b) => med >= b.lo && med < b.hi) : undefined

  const right = (
    <select
      value={dimension}
      onChange={(e) => setDimension(e.target.value)}
      className="px-1.5 py-0.5 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
    >
      {DIMENSIONS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
    </select>
  )

  // 明细 (展开): 落在每价位的竞品名
  const detail = (
    <div className="max-h-56 overflow-auto">
      <table className="w-full text-[11px]">
        <thead className="text-claude-textWeak dark:text-claude-textWeakDark">
          <tr className="text-left">
            <th className="font-normal py-1">价位</th>
            <th className="font-normal py-1">竞品</th>
            <th className="font-normal py-1 text-right">展示价</th>
          </tr>
        </thead>
        <tbody>
          {rows
            .map((r) => ({ name: (r.spu_name as string) || (r.spu_id as string) || '—', price: num(r.display_price) }))
            .filter((r) => Number.isFinite(r.price) && r.price > 0)
            .sort((a, b) => a.price - b.price)
            .map((r, i) => (
              <tr key={i} className="border-t border-claude-borderSoft/50 dark:border-claude-borderSoftDark/50">
                <td className="py-1 text-claude-textWeak whitespace-nowrap">¥{fmtNum(r.price)}</td>
                <td className="py-1 text-claude-text dark:text-claude-textDark truncate max-w-[260px]" title={r.name}>{r.name}</td>
                <td className="py-1 text-right tabular-nums">¥{fmtNum(r.price)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  )

  const stat = med != null
    ? `${prices.length} 个竞品 · 中位价 ¥${fmtNum(med)} · 区间 ¥${fmtNum(Math.min(...prices))}–${fmtNum(Math.max(...prices))}`
    : `${prices.length} 个竞品`

  return (
    <ChartCard
      title="价格带直方图"
      subtitle="同行竞品定价分布"
      asOf={asOf}
      headerRight={right}
      detail={prices.length > 0 ? detail : undefined}
      detailLabel="看竞品明细"
    >
      {loading && !res ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : prices.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无竞品价格数据（落库后或换榜单维度）</div>
      ) : (
        <div className="space-y-2">
          <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark px-1">{stat}</div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bands} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" interval={0} angle={-20} textAnchor="end" height={42} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" width={28} />
                <Tooltip
                  contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                  formatter={(v) => [`${v} 个竞品`, '']}
                  labelFormatter={(l) => `¥${l} 价位`}
                />
                {medBand && (
                  <ReferenceLine x={medBand.label} stroke="#c96442" strokeDasharray="4 3"
                    label={{ value: '中位价', position: 'top', fontSize: 10, fill: '#c96442' }} />
                )}
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {bands.map((_b, i) => <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark px-1">
            源: 云图竞品展示价 (非实际成交价·参考用 / 非本店实售价 / 非脱敏 GMV 区间)
          </div>
        </div>
      )}
    </ChartCard>
  )
}
