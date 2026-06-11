// src/renderer/components/analysis/econ/EconOverviewTable.tsx
//
// 经济账面 (BI 第 4 面, 2026-06-11): SKU 经济卡总览表.
// econOverview() 一次拉全量 (员工口径: public+shared 成本, 售价取 price_min, 抖音扣点),
// 表头三列 (售价/净利/毛利率) 可点排序, headerRight 导出 CSV. 与时间窗无关.
import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import type { EconOverviewResult } from '@shared/types'
import { ChartCard } from '../ChartCard'
import { downloadCsv } from '@/lib/export-csv'
import { fmtYuan, fmtRatePct } from './econ-utils'
import { cn } from '@/lib/cn'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'

type SortKey = 'margin_pct' | 'net_profit' | 'price_min'

export function EconOverviewTable() {
  const { refreshNonce } = useAnalyticsControls()
  const [result, setResult] = useState<EconOverviewResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [sortKey, setSortKey] = useState<SortKey>('margin_pct')
  const [sortDesc, setSortDesc] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics.econOverview()
      .then((r) => { if (alive) setResult(r) })
      .catch((e) => {
        if (alive) setResult({ ok: false, rows: [], fee_rate: 0.05, fee_rate_source: 'default', as_of: null, error: (e as Error).message })
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [refreshNonce])

  const rows = useMemo(() => {
    const list = [...(result?.rows || [])]
    list.sort((a, b) => {
      const av = a[sortKey]
      const bv = b[sortKey]
      if (av == null && bv == null) return 0
      if (av == null) return 1   // null 永远沉底
      if (bv == null) return -1
      return sortDesc ? bv - av : av - bv
    })
    return list
  }, [result, sortKey, sortDesc])

  const avgMargin = useMemo(() => {
    const ms = (result?.rows || []).map((r) => r.margin_pct).filter((m): m is number => m != null)
    return ms.length ? ms.reduce((s, m) => s + m, 0) / ms.length : null
  }, [result])

  const priceAge = (() => {
    if (!result?.price_as_of) return ''
    const ms = Date.now() - new Date(result.price_as_of).getTime()
    const stale = ms > 48 * 3600_000 ? '（陈旧，重登抖店刷新）' : ''
    return ` · 售价更新于 ${result.price_as_of.slice(0, 10)}${stale}`
  })()
  const subtitle = result?.ok
    ? `${result.rows.length} SKU · 平均毛利率 ${fmtRatePct(avgMargin)} · 抖音扣点 ${fmtRatePct(result.fee_rate)}（${result.fee_rate_source === 'channel_fees' ? 'channel_fees' : '兜底默认'}）${priceAge}`
    : undefined

  const onExport = () => {
    downloadCsv(
      'sku-经济总览.csv',
      ['sku_id', 'SKU名称', '售价', '单件成本', '扣点后净利', '毛利率%', '保本价', '保本ROAS', '成本行数', '有自有成本', '含共享成本', '有配方映射'],
      rows.map((r) => [
        r.sku_id, r.sku_name, r.price_min, r.unit_cost_total, r.net_profit,
        r.margin_pct == null ? null : +(r.margin_pct * 100).toFixed(2),
        r.breakeven_price, r.breakeven_roas, r.cost_item_count,
        r.has_own_costs ? '是' : '否',
        (r.shared_cost_total ?? 0) > 0 ? '是' : '否',
        r.has_components ? '是' : '否',
      ]),
    )
  }

  const onSort = (k: SortKey) => {
    if (sortKey === k) setSortDesc((d) => !d)
    else { setSortKey(k); setSortDesc(true) }
  }

  const sortMark = (k: SortKey) => (sortKey === k ? (sortDesc ? ' ▼' : ' ▲') : '')

  const headerRight = (
    <button
      type="button"
      onClick={onExport}
      disabled={!rows.length}
      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark disabled:opacity-40"
    >
      <Download className="w-3 h-3" /> 导出 CSV
    </button>
  )

  return (
    <ChartCard title="SKU 经济总览" subtitle={subtitle} asOf={result?.as_of ?? null} headerRight={headerRight}>
      {loading ? (
        <div className="h-32 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中…</div>
      ) : !result?.ok ? (
        <div className="text-[11px] text-claude-error">{result?.error || '加载失败'}</div>
      ) : rows.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] whitespace-nowrap">
            <thead>
              <tr className="text-left text-claude-textWeak dark:text-claude-textWeakDark border-b border-claude-borderSoft dark:border-claude-borderSoftDark">
                <th className="py-1.5 pr-3 font-medium">SKU</th>
                <th className="py-1.5 pr-3 font-medium cursor-pointer select-none" onClick={() => onSort('price_min')}>售价{sortMark('price_min')}</th>
                <th className="py-1.5 pr-3 font-medium">单件成本</th>
                <th className="py-1.5 pr-3 font-medium cursor-pointer select-none" onClick={() => onSort('net_profit')}>扣点后净利{sortMark('net_profit')}</th>
                <th className="py-1.5 pr-3 font-medium cursor-pointer select-none" onClick={() => onSort('margin_pct')}>毛利率{sortMark('margin_pct')}</th>
                <th className="py-1.5 pr-3 font-medium">保本价</th>
                <th className="py-1.5 pr-3 font-medium">保本ROAS</th>
                <th className="py-1.5 pr-3 font-medium">成本行数</th>
                <th className="py-1.5 font-medium">映射</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sku_id} className="border-b border-claude-borderSoft/60 dark:border-claude-borderSoftDark/60 text-claude-text dark:text-claude-textDark">
                  <td className="py-1.5 pr-3 max-w-[220px]">
                    <span className="flex items-center gap-1">
                      <span className="truncate" title={`${r.sku_id}${r.sku_name ? ' · ' + r.sku_name : ''}`}>
                        {r.sku_name || r.sku_id}
                      </span>
                      {!r.has_own_costs && (
                        <span className="shrink-0 px-1 py-px text-[9px] rounded bg-claude-warning/15 text-claude-warning" title="没有自有成本行（只有共享兜底），经济字段无法计算——用 record_cost 录入">
                          缺成本
                        </span>
                      )}
                      {(r.price_min == null || r.price_min <= 0) && (
                        <span className="shrink-0 px-1 py-px text-[9px] rounded bg-claude-warning/15 text-claude-warning" title="抖店抓价失败把售价写成了 0，经济字段无法计算——重登抖店后会自动恢复">
                          无售价
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{fmtYuan(r.price_min)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{fmtYuan(r.unit_cost_total)}</td>
                  <td className={cn(
                    'py-1.5 pr-3 tabular-nums',
                    r.net_profit != null && r.net_profit < 0 && 'text-claude-error',
                  )}>{fmtYuan(r.net_profit)}</td>
                  <td className="py-1.5 pr-3">
                    {r.margin_pct == null ? (
                      <span className="text-claude-textWeak dark:text-claude-textWeakDark">—</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-14 h-1.5 rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden inline-block">
                          <span
                            className={cn('block h-full rounded-full', r.margin_pct >= 0 ? 'bg-claude-success' : 'bg-claude-error')}
                            style={{ width: `${Math.min(100, Math.max(2, Math.abs(r.margin_pct) * 100))}%` }}
                          />
                        </span>
                        <span className={cn('tabular-nums', r.margin_pct >= 0 ? 'text-claude-success' : 'text-claude-error')}>
                          {fmtRatePct(r.margin_pct)}
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{fmtYuan(r.breakeven_price)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{r.breakeven_roas == null ? '—' : r.breakeven_roas.toFixed(2)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">
                    {r.cost_item_count}
                    {(r.shared_cost_total ?? 0) > 0 && (
                      <span className="ml-1 px-1 py-px text-[9px] rounded bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textSoft dark:text-claude-textSoftDark">含共享</span>
                    )}
                  </td>
                  <td className="py-1.5">{r.has_components ? '✓' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
            员工口径成本（public+shared），售价取 price_min，未含广告费/退款
          </div>
        </div>
      )}
    </ChartCard>
  )
}
