// src/renderer/components/analysis/econ/EconChannelComparePanel.tsx
//
// 经济账面 (BI 第 4 面, 2026-06-11): 工厂单品跨渠道价格账对比.
// econBarcodes() 拉条码清单做选择器 → econChannelCompare({barcode}) 渲渠道卡片 grid
// (同渠道多 qty 档全列, null 显 '—', 缺数渠道明示不兜底编数) + 抖音参考卡 (cost_items 口径),
// 下方挂 EconCompositionChart 成本构成. 与时间窗无关.
import { useEffect, useMemo, useState } from 'react'
import type { EconBarcodeRow, EconChannelCompareResult, EconChannelCostRow } from '@shared/types'
import { ChartCard } from '../ChartCard'
import { EconCompositionChart } from './EconCompositionChart'
import { fmtYuan, fmtRatePct, channelLabel } from './econ-utils'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'

export function EconChannelComparePanel() {
  const { refreshNonce } = useAnalyticsControls()
  const [barcodes, setBarcodes] = useState<EconBarcodeRow[]>([])
  const [bcError, setBcError] = useState<string | null>(null)
  const [bcLoading, setBcLoading] = useState(true)
  const [selected, setSelected] = useState('')
  const [compare, setCompare] = useState<EconChannelCompareResult | null>(null)
  const [cmpLoading, setCmpLoading] = useState(false)

  // 条码清单 (顶栏刷新 refreshNonce 重拉); 默认选第一个有渠道数据的
  useEffect(() => {
    let alive = true
    window.api.analytics.econBarcodes()
      .then((r) => {
        if (!alive) return
        if (!r.ok) { setBcError(r.error || '加载失败'); return }
        setBarcodes(r.rows)
        const first = r.rows.find((b) => b.channels.length > 0) || r.rows[0]
        if (first) setSelected((cur) => cur || first.barcode)  // 刷新重拉时保留老板已选条码
      })
      .catch((e) => { if (alive) setBcError((e as Error).message) })
      .finally(() => { if (alive) setBcLoading(false) })
    return () => { alive = false }
  }, [refreshNonce])

  useEffect(() => {
    if (!selected) { setCompare(null); return }
    let alive = true
    setCmpLoading(true)
    window.api.analytics.econChannelCompare({ barcode: selected })
      .then((r) => { if (alive) setCompare(r) })
      .catch((e) => { if (alive) setCompare({ ok: false, barcode: selected, rows: [], price_list: null, douyin_refs: [], error: (e as Error).message }) })
      .finally(() => { if (alive) setCmpLoading(false) })
    return () => { alive = false }
  }, [selected])

  // 按渠道分组 (同渠道多 qty 档放一卡)
  const byChannel = useMemo(() => {
    const map = new Map<string, EconChannelCostRow[]>()
    for (const row of compare?.rows || []) {
      if (!map.has(row.channel)) map.set(row.channel, [])
      map.get(row.channel)!.push(row)
    }
    return [...map.entries()]
  }, [compare])

  return (
    <div className="space-y-4">
      <ChartCard title="渠道对比" subtitle="工厂单品跨渠道价格账（accounting 字典）">
        {bcLoading ? (
          <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中…</div>
        ) : bcError ? (
          <div className="text-[11px] text-claude-error">{bcError}</div>
        ) : barcodes.length === 0 ? (
          <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据</div>
        ) : (
          <div className="space-y-3">
            {/* 工厂单品选择器 */}
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="w-full px-2 py-1 text-[11px] rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
              title="选工厂单品（条码）"
            >
              {barcodes.map((b) => (
                <option key={b.barcode} value={b.barcode}>
                  {b.product_name}{b.spec ? ` ${b.spec}` : ''}{b.unit_price != null ? ` ${fmtYuan(b.unit_price)}` : ''}
                </option>
              ))}
            </select>

            {cmpLoading ? (
              <div className="h-24 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中…</div>
            ) : !compare ? null : !compare.ok ? (
              <div className="text-[11px] text-claude-error">{compare.error || '加载失败'}</div>
            ) : (
              <>
                {compare.price_list && (
                  <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
                    出厂价 {fmtYuan(compare.price_list.unit_price)}
                    {compare.price_list.case_price != null && ` · 箱价 ${fmtYuan(compare.price_list.case_price)}`}
                    {compare.price_list.pack_size != null && ` · ${compare.price_list.pack_size} 入/箱`}
                  </div>
                )}
                {byChannel.length === 0 && compare.douyin_refs.length === 0 ? (
                  <div className="h-16 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">该条码暂无渠道经济账数据</div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {byChannel.map(([ch, rows]) => (
                      <ChannelCard key={ch} channel={ch} rows={rows} />
                    ))}
                    {compare.douyin_refs.length > 0 && (
                      <div className="rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark p-2.5">
                        <div className="text-[12px] font-medium text-claude-text dark:text-claude-textDark mb-1.5">抖音参考</div>
                        <div className="space-y-1.5">
                          {compare.douyin_refs.map((d) => (
                            <div key={d.sku_id} className="text-[11px] text-claude-text dark:text-claude-textDark">
                              <div className="truncate text-claude-textSoft dark:text-claude-textSoftDark" title={`${d.sku_id}${d.sku_name ? ' · ' + d.sku_name : ''}`}>
                                {d.sku_name || d.sku_id}
                              </div>
                              <div className="flex gap-3 tabular-nums">
                                <span>售价 {fmtYuan(d.price_min)}</span>
                                <span>成本 {fmtYuan(d.unit_cost_total)}</span>
                                <span>毛利率 {fmtRatePct(d.margin_pct)}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="mt-1.5 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">抖店口径 = cost_items</div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </ChartCard>

      {/* 成本构成 (跟着选中的条码走) */}
      {selected && <EconCompositionChart barcode={selected} />}
    </div>
  )
}

// 单渠道卡: 同渠道多 qty 档全部列出
function ChannelCard({ channel, rows }: { channel: string; rows: EconChannelCostRow[] }) {
  // jd_pop 关键字段全 null → 数据不全
  const allKeyNull = rows.every(
    (r) => r.factory_price == null && r.breakeven_price == null && r.actual_price == null && r.profit == null,
  )
  return (
    <div className="rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark p-2.5">
      <div className="text-[12px] font-medium text-claude-text dark:text-claude-textDark mb-1.5">{channelLabel(channel)}</div>
      {channel === 'jd_pop' && allKeyNull ? (
        <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">数据不全（仅费率组件）</div>
      ) : (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={`${r.qty}-${i}`} className={i > 0 ? 'pt-2 border-t border-dashed border-claude-borderSoft dark:border-claude-borderSoftDark' : undefined}>
              {r.qty != null && (
                <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark mb-0.5">×{r.qty} 件档</div>
              )}
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-claude-text dark:text-claude-textDark tabular-nums">
                <Field label="出厂价" value={fmtYuan(r.factory_price)} />
                <Field label="保本价" value={fmtYuan(r.breakeven_price)} />
                <Field label="实际售价" value={fmtYuan(r.actual_price)} />
                <Field label="日常价" value={fmtYuan(r.daily_price)} />
                <Field label="利润" value={fmtYuan(r.profit)} />
                <Field label="利润率" value={fmtRatePct(r.profit_rate)} />
                {channel === 'jd_self' && <Field label="毛保" value={fmtYuan(r.gross_guarantee)} />}
                {channel === 'jd_self' && <Field label="推广费" value={fmtYuan(r.promo_fee)} />}
              </div>
            </div>
          ))}
        </div>
      )}
      {channel === 'jd_self' && (
        <div className="mt-1.5 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
          毛保供货制（毛保/推广费），利润口径与扣点制不可直比
        </div>
      )}
    </div>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-claude-textWeak dark:text-claude-textWeakDark">{label}</span>
      <span>{value}</span>
    </div>
  )
}
