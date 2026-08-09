// src/renderer/components/analysis/econ/LogisticsCalculator.tsx
//
// 经济账面 (BI 第 4 面, 2026-06-11): 物流运费测算器 (交互卡, 不用图表).
// 三种重量来源: SKU 配方累加 / 工厂单品条码×件数 / 手输 kg → 选目的省 →
// econLogisticsQuote() 落档算运费. 缺重量/进位口径未确认都明示警告, 不兜底编数.
import { useEffect, useState } from 'react'
import { Calculator } from 'lucide-react'
import type { EconBarcodeRow, EconLogisticsQuoteArg, EconLogisticsQuoteResult } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from '../ChartCard'
import { fmtYuan } from './econ-utils'
import { cn } from '@/lib/cn'

type Mode = 'sku' | 'barcode' | 'weight'

const MODES: { key: Mode; label: string }[] = [
  { key: 'sku', label: '按 SKU' },
  { key: 'barcode', label: '按工厂单品' },
  { key: 'weight', label: '手输重量' },
]

const WEIGHT_SOURCE_LABELS: Record<string, string> = {
  explicit: '手输重量',
  sku_components: 'SKU 配方累加',
  barcode: '单条码重量',
}

export function LogisticsCalculator() {
  const { dimensions, refreshNonce } = useAnalyticsControls()
  const [mode, setMode] = useState<Mode>('sku')
  const [skuId, setSkuId] = useState('')
  const [barcodes, setBarcodes] = useState<EconBarcodeRow[]>([])
  const [barcode, setBarcode] = useState('')
  const [weightKg, setWeightKg] = useState('1')
  const [qty, setQty] = useState('1')
  const [provinces, setProvinces] = useState<string[]>([])
  const [province, setProvince] = useState('')
  const [provError, setProvError] = useState<string | null>(null)
  const [quote, setQuote] = useState<EconLogisticsQuoteResult | null>(null)
  const [calcLoading, setCalcLoading] = useState(false)
  const [calcError, setCalcError] = useState<string | null>(null)

  // 省份 + 条码清单 (顶栏刷新按钮 refreshNonce 触发重拉)
  useEffect(() => {
    let alive = true
    window.api.analytics.econLogisticsProvinces()
      .then((r) => {
        if (!alive) return
        if (!r.ok) { setProvError(r.error || '省份清单加载失败'); return }
        setProvinces(r.provinces)
        if (r.provinces.length) setProvince(r.provinces[0])
      })
      .catch((e) => { if (alive) setProvError((e as Error).message) })
    window.api.analytics.econBarcodes()
      .then((r) => {
        if (!alive || !r.ok) return
        setBarcodes(r.rows)
        const first = r.rows.find((b) => b.has_weight) || r.rows[0]
        if (first) setBarcode(first.barcode)
      })
      .catch(() => undefined)
    return () => { alive = false }
  }, [refreshNonce])

  // SKU 默认值跟全局维度选项走
  useEffect(() => {
    if (!skuId && dimensions?.skus.length) setSkuId(dimensions.skus[0].sku_id)
  }, [dimensions, skuId])

  const canCalc = !!province && !calcLoading && (
    mode === 'sku' ? !!skuId : mode === 'barcode' ? !!barcode : parseFloat(weightKg) > 0
  )

  const onCalc = async () => {
    if (!canCalc) return
    setCalcLoading(true)
    setCalcError(null)
    try {
      const arg: EconLogisticsQuoteArg = { dest_province: province }
      if (mode === 'sku') arg.sku_id = skuId
      else if (mode === 'barcode') {
        arg.barcode = barcode
        arg.qty = Math.max(1, parseInt(qty, 10) || 1)
      } else {
        arg.weight_kg = parseFloat(weightKg)
      }
      const r = await window.api.analytics.econLogisticsQuote(arg)
      setQuote(r)
      if (!r.ok) setCalcError(r.error || '测算失败')
    } catch (e) {
      setQuote(null)
      setCalcError((e as Error).message)
    } finally {
      setCalcLoading(false)
    }
  }

  const selCls = 'px-2 py-1 text-[11px] rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark'

  return (
    <ChartCard title="物流测算器" subtitle="重量 × 目的省 → 运价档位">
      <div className="space-y-2.5">
        {/* 模式切换 chips */}
        <div className="inline-flex rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark overflow-hidden">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => { setMode(m.key); setQuote(null); setCalcError(null) }}
              className={cn(
                'px-2.5 py-1 text-[11px] transition-colors',
                mode === m.key
                  ? 'bg-claude-accent text-white'
                  : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* 输入区 */}
        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'sku' && (
            <select value={skuId} onChange={(e) => setSkuId(e.target.value)} className={cn(selCls, 'max-w-[240px]')} title="选 SKU">
              {!dimensions?.skus.length && <option value="">（无 SKU 维度数据）</option>}
              {(dimensions?.skus || []).map((s) => (
                <option key={s.sku_id} value={s.sku_id}>
                  {s.sku_id}{s.name ? ` · ${s.name.slice(0, 14)}` : ''}
                </option>
              ))}
            </select>
          )}
          {mode === 'barcode' && (
            <>
              <select value={barcode} onChange={(e) => setBarcode(e.target.value)} className={cn(selCls, 'max-w-[240px]')} title="选工厂单品">
                {!barcodes.length && <option value="">（无条码数据）</option>}
                {barcodes.map((b) => (
                  <option key={b.barcode} value={b.barcode}>
                    {b.product_name}{b.spec ? ` ${b.spec}` : ''}{b.has_weight ? '' : '（缺重量）'}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
                件数
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className={cn(selCls, 'w-16')}
                />
              </label>
            </>
          )}
          {mode === 'weight' && (
            <label className="flex items-center gap-1 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
              重量
              <input
                type="number"
                min={0}
                step={0.1}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className={cn(selCls, 'w-20')}
              />
              kg
            </label>
          )}
          <select value={province} onChange={(e) => setProvince(e.target.value)} className={cn(selCls, 'max-w-[140px]')} title="目的省">
            {!provinces.length && <option value="">（无省份数据）</option>}
            {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <button
            type="button"
            onClick={() => void onCalc()}
            disabled={!canCalc}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-claude-md bg-claude-accent text-white disabled:opacity-40"
          >
            <Calculator className="w-3 h-3" /> {calcLoading ? '测算中…' : '测算'}
          </button>
        </div>

        {provError && <div className="text-[10px] text-claude-error">{provError}</div>}
        {calcError && <div className="text-[10px] text-claude-error">{calcError}</div>}

        {/* 结果卡 */}
        {quote?.ok && (
          <div className="rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bgSoft dark:bg-claude-bgSoftDark p-3 space-y-1">
            <div className="text-xl font-semibold text-claude-text dark:text-claude-textDark tabular-nums">
              运费 {fmtYuan(quote.price)}
            </div>
            <div className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
              重量 {quote.weight_kg != null ? `${quote.weight_kg} kg` : '—'}
              {quote.weight_source && `（${WEIGHT_SOURCE_LABELS[quote.weight_source] || quote.weight_source}）`}
              {' · '}{quote.dest_province}
            </div>
            <div className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
              {quote.extra_per_kg != null
                ? `>3KG：${quote.tier ? `${quote.tier.from}–${quote.tier.to ?? '∞'} KG 档基础价` : '基础价'} + 续重 ${fmtYuan(quote.extra_per_kg)}/KG（按实际重量）`
                : quote.tier
                  ? `落档 ${quote.tier.from}–${quote.tier.to ?? '∞'} KG`
                  : '落档信息缺失'}
              {quote.carrier && ` · 承运商 ${quote.carrier}`}
            </div>
            {quote.formula_note && (
              <div className="text-[10px] text-claude-warning">{quote.formula_note}</div>
            )}
            {quote.missing_weights.length > 0 && (
              <div className="text-[10px] text-claude-warning">
                以下组件缺重量数据：{quote.missing_weights.join('、')}
              </div>
            )}
            <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
              对比：当前成本里录的默认运费兜底 5 元
            </div>
          </div>
        )}
      </div>
    </ChartCard>
  )
}
