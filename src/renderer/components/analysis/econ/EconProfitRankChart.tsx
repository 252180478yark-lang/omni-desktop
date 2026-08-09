// src/renderer/components/analysis/econ/EconProfitRankChart.tsx
//
// 经济账面 (BI 第 4 面, 2026-06-11): 毛利×销售联动 (估算).
// 窗口 GMV (mvp_daily_metric) × 单件毛利率 (accounting 经济卡) → 估算毛利排行.
// 唯一吃全局时间窗的经济账图: depKey 变化 refetch. 双条 div 自绘 (GMV 灰条 + 毛利彩条).
import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import type { EconProfitRankResult } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from '../ChartCard'
import { downloadCsv } from '@/lib/export-csv'
import { fmtMetric } from '@/lib/metric-format'
import { fmtRatePct } from './econ-utils'
import { cn } from '@/lib/cn'

export function EconProfitRankChart() {
  const { queryArg, depKey } = useAnalyticsControls()
  const [result, setResult] = useState<EconProfitRankResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics.econProfitRank({ range: queryArg.range })
      .then((r) => { if (alive) setResult(r) })
      .catch((e) => {
        if (alive) setResult({ ok: false, rows: [], estimate_note: '', as_of: null, error: (e as Error).message })
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey])

  const rows = result?.rows || []
  const maxGmv = useMemo(() => Math.max(0.01, ...rows.map((r) => r.gmv)), [rows])
  const maxProfit = useMemo(
    () => Math.max(0.01, ...rows.map((r) => Math.abs(r.est_gross_profit ?? 0))),
    [rows],
  )

  const onExport = () => {
    downloadCsv(
      '毛利×销售排行.csv',
      ['sku_id', 'SKU名称', 'GMV', '毛利率%', '估算毛利'],
      rows.map((r) => [
        r.sku_id, r.sku_name, r.gmv,
        r.margin_pct == null ? null : +(r.margin_pct * 100).toFixed(2),
        r.est_gross_profit,
      ]),
    )
  }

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
    <ChartCard title="毛利 × 销售" subtitle="窗口 GMV × 单件毛利率（估算）" asOf={result?.as_of ?? null} headerRight={headerRight}>
      {loading && !result ? (
        <div className="h-32 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中…</div>
      ) : !result?.ok ? (
        <div className="text-[11px] text-claude-error">{result?.error || '加载失败'}</div>
      ) : rows.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据</div>
      ) : (
        <div>
          <div className="space-y-1.5">
            {rows.map((r) => (
              <div key={r.sku_id} className="flex items-center gap-2">
                <span
                  className="w-36 shrink-0 truncate text-[11px] text-claude-text dark:text-claude-textDark"
                  title={`${r.sku_id}${r.sku_name ? ' · ' + r.sku_name : ''}`}
                >
                  {r.sku_name || r.sku_id}
                </span>
                <div className="flex-1 min-w-0 space-y-0.5">
                  {/* GMV 灰条 */}
                  <div className="h-1.5 rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden">
                    <div
                      className="h-full rounded-full bg-claude-textWeak/50 dark:bg-claude-textWeakDark/60"
                      style={{ width: `${Math.max(2, (r.gmv / maxGmv) * 100)}%` }}
                    />
                  </div>
                  {/* 估算毛利彩条 (负毛利红) */}
                  <div className="h-1.5 rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        (r.est_gross_profit ?? 0) >= 0 ? 'bg-claude-success' : 'bg-claude-error',
                      )}
                      style={{ width: `${r.est_gross_profit == null ? 0 : Math.max(2, (Math.abs(r.est_gross_profit) / maxProfit) * 100)}%` }}
                    />
                  </div>
                </div>
                <div className="w-24 shrink-0 text-right text-[10px] tabular-nums leading-tight">
                  <div className="text-claude-textWeak dark:text-claude-textWeakDark">GMV {fmtMetric(r.gmv, '元')}</div>
                  <div className={cn(
                    (r.est_gross_profit ?? 0) >= 0 ? 'text-claude-success' : 'text-claude-error',
                  )}>
                    毛利 {r.est_gross_profit == null ? '—' : fmtMetric(r.est_gross_profit, '元')}
                  </div>
                </div>
                <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-claude-textSoft dark:text-claude-textSoftDark">
                  {fmtRatePct(r.margin_pct)}
                </span>
              </div>
            ))}
          </div>
          {result.estimate_note && (
            <div className="mt-2.5 text-[10px] text-claude-warning">{result.estimate_note}</div>
          )}
        </div>
      )}
    </ChartCard>
  )
}
