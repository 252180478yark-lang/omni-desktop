// src/renderer/components/analysis/econ/EconCompositionChart.tsx
//
// 经济账面 (BI 第 4 面, 2026-06-11): 成本构成.
//   - barcode 模式: channel_product_costs 的 components 展开 — 金额段渲横向堆叠条
//     (按渠道+qty 分组), 费率段/价格段渲 chip 行.
//   - skuId 模式: 抖音 cost_items 明细, div 自绘横条 + 共享行标记.
import { useEffect, useMemo, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import type { EconCompositionResult } from '@shared/types'
import { ChartCard } from '../ChartCard'
import { SERIES_COLORS } from '@/lib/metric-format'
import { chartTooltipStyle } from '@/lib/chart-theme'
import { fmtYuan, fmtRatePct, channelLabel } from './econ-utils'

interface Props {
  barcode?: string
  skuId?: string
}

export function EconCompositionChart({ barcode, skuId }: Props) {
  const [result, setResult] = useState<EconCompositionResult | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!barcode && !skuId) { setResult(null); return }
    let alive = true
    setLoading(true)
    window.api.analytics.econComposition({ barcode, sku_id: skuId })
      .then((r) => { if (alive) setResult(r) })
      .catch((e) => { if (alive) setResult({ ok: false, error: (e as Error).message }) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [barcode, skuId])

  // 金额段按 渠道+qty 分组 → 堆叠条数据 (一组一行, 每个 components key 一段)
  const amountGroups = useMemo(() => {
    const sec = result?.channel_sections
    if (!sec) return { data: [] as Record<string, string | number>[], keys: [] as string[] }
    const map = new Map<string, Record<string, string | number>>()
    const keys: string[] = []
    for (const row of sec.amounts) {
      if (row.value == null) continue
      const gk = channelLabel(row.channel) + (row.qty != null ? ` ×${row.qty}` : '')
      if (!map.has(gk)) map.set(gk, { name: gk })
      map.get(gk)![row.key] = row.value
      if (!keys.includes(row.key)) keys.push(row.key)
    }
    return { data: [...map.values()], keys }
  }, [result])

  const sec = result?.channel_sections
  const douyinItems = result?.douyin_items
  const maxDouyin = useMemo(
    () => Math.max(0.01, ...(douyinItems || []).map((i) => i.unit_cost_each ?? 0)),
    [douyinItems],
  )

  return (
    <ChartCard title="成本构成" subtitle={barcode ? `条码 ${barcode}` : skuId ? `SKU ${skuId}` : undefined}>
      {!barcode && !skuId ? (
        <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">先选一个工厂单品或 SKU</div>
      ) : loading ? (
        <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中…</div>
      ) : !result?.ok ? (
        <div className="text-[11px] text-claude-error">{result?.error || '加载失败'}</div>
      ) : sec ? (
        <div className="space-y-3">
          {/* 金额段: 横向堆叠条 */}
          {amountGroups.data.length > 0 ? (
            <div style={{ height: Math.max(120, amountGroups.data.length * 44 + 56) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={amountGroups.data} layout="vertical" margin={{ top: 4, right: 12, bottom: 0, left: 4 }}>
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" />
                  <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" />
                  <Tooltip
                    contentStyle={chartTooltipStyle()}
                    formatter={(v, name) => [fmtYuan(v as number), String(name)]}
                  />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  {amountGroups.keys.map((k, i) => (
                    <Bar key={k} dataKey={k} stackId="amt" fill={SERIES_COLORS[i % SERIES_COLORS.length]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">无金额段数据</div>
          )}
          {/* 费率段 chips (存 0-1, ×100 显示) */}
          {sec.rates.length > 0 && (
            <ChipRow
              label="费率"
              chips={sec.rates.filter((r) => r.value != null).map((r) =>
                `${channelLabel(r.channel)}${r.qty != null ? `×${r.qty}` : ''} ${r.key} ${fmtRatePct(r.value)}`)}
            />
          )}
          {/* 价格段 chips */}
          {sec.prices.length > 0 && (
            <ChipRow
              label="价格"
              chips={sec.prices.filter((r) => r.value != null).map((r) =>
                `${channelLabel(r.channel)}${r.qty != null ? `×${r.qty}` : ''} ${r.key} ${fmtYuan(r.value)}`)}
            />
          )}
          {/* 白名单外 key 也给看 (不藏数据) */}
          {sec.other.length > 0 && (
            <ChipRow
              label="其他"
              chips={sec.other.filter((r) => r.value != null).map((r) =>
                `${channelLabel(r.channel)}${r.qty != null ? `×${r.qty}` : ''} ${r.key} ${r.value}`)}
            />
          )}
        </div>
      ) : douyinItems ? (
        douyinItems.length === 0 ? (
          <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据</div>
        ) : (
          <div className="space-y-1">
            {douyinItems.map((it, i) => (
              <div key={`${it.category}-${it.item_name}-${i}`} className="flex items-center gap-2 py-0.5">
                <span className="w-36 shrink-0 truncate text-[11px] text-claude-text dark:text-claude-textDark" title={`${it.category} / ${it.item_name}`}>
                  {it.item_name}
                </span>
                <span className="w-12 shrink-0 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark truncate">{it.category}</span>
                <div className="flex-1 min-w-0 h-1.5 rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden">
                  <div
                    className="h-full rounded-full bg-claude-accent/70"
                    style={{ width: `${Math.max(2, ((it.unit_cost_each ?? 0) / maxDouyin) * 100)}%` }}
                  />
                </div>
                <span className="w-16 shrink-0 text-right text-[11px] tabular-nums text-claude-textSoft dark:text-claude-textSoftDark">
                  {fmtYuan(it.unit_cost_each)}
                </span>
                <span className="w-10 shrink-0 text-right">
                  {it.is_shared && (
                    <span className="px-1 py-px text-[9px] rounded bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textSoft dark:text-claude-textSoftDark">共享</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据</div>
      )}
    </ChartCard>
  )
}

function ChipRow({ label, chips }: { label: string; chips: string[] }) {
  if (!chips.length) return null
  return (
    <div className="flex items-start gap-2">
      <span className="shrink-0 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark pt-0.5">{label}</span>
      <div className="flex flex-wrap gap-1">
        {chips.map((c, i) => (
          <span
            key={`${c}-${i}`}
            className="px-1.5 py-0.5 text-[10px] rounded-full border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-textSoft dark:text-claude-textSoftDark"
          >
            {c}
          </span>
        ))}
      </div>
    </div>
  )
}
