// src/renderer/components/analysis/FiveAChart.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 5A 人群分层 (操盘手面人群).
//   - A1-A5 漏斗条 (资产存量 + 环比)
//   - 总资产 vs 行业 TOP20/50/100 标杆
//   - A3 蓄水专项 (覆盖率 / 流入率)
import { useEffect, useState } from 'react'
import type { AnalyticsFiveAResult } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from './ChartCard'
import { fmtNum, fmtPct, fmtMetric, deltaColor, deltaArrow, SERIES_COLORS } from '@/lib/metric-format'

export function FiveAChart() {
  const { queryArg, depKey } = useAnalyticsControls()
  const [data, setData] = useState<AnalyticsFiveAResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .fiveA(queryArg)
      .then((r) => { if (alive) setData(r) })
      .catch(() => { if (alive) setData(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [depKey, queryArg])

  const layers = data?.layers || []
  const maxVal = Math.max(1, ...layers.map((l) => l.value ?? 0))

  // 总资产处于哪一档 (TOP20/50/100)
  const bm = data?.benchmark
  let tier = '—'
  if (data?.total != null && bm) {
    if (bm.top20 != null && data.total >= bm.top20) tier = '行业 TOP20'
    else if (bm.top50 != null && data.total >= bm.top50) tier = '行业 TOP50'
    else if (bm.top100 != null && data.total >= bm.top100) tier = '行业 TOP100'
    else tier = 'TOP100 以外'
  }

  return (
    <ChartCard title="5A 人群分层" subtitle="资产分布 · 行业对标" asOf={data?.as_of ?? null}>
      {loading && !data ? (
        <div className="h-48 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : layers.every((l) => l.value == null) ? (
        <div className="h-48 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无 5A 资产数据</div>
      ) : (
        <div className="space-y-3">
          {/* 总览 */}
          <div className="flex items-center gap-3 flex-wrap text-[11px]">
            <span className="text-claude-textSoft dark:text-claude-textSoftDark">总资产 <b className="text-claude-text dark:text-claude-textDark">{fmtNum(data?.total ?? null)}</b></span>
            {data?.industry_rank != null && <span className="text-claude-textWeak dark:text-claude-textWeakDark">行业第 {data.industry_rank} 名</span>}
            <span className="px-1.5 py-0.5 rounded-full bg-claude-accent/10 text-claude-accent">{tier}</span>
          </div>
          {/* A1-A5 条 */}
          <div className="space-y-2">
            {layers.map((l, i) => {
              const width = l.value != null ? Math.max(3, (l.value / maxVal) * 100) : 3
              return (
                <div key={l.layer} className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">{l.label}</span>
                  <div className="flex-1 h-6 rounded bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden relative">
                    <div className="h-full rounded" style={{ width: `${width}%`, backgroundColor: SERIES_COLORS[i % SERIES_COLORS.length] }} />
                    <span className="absolute inset-y-0 left-2 flex items-center text-[10px] font-medium text-claude-text dark:text-claude-textDark">{fmtNum(l.value)}</span>
                  </div>
                  <span className={`w-12 shrink-0 text-right text-[10px] ${deltaColor(l.delta_pct)}`}>
                    {deltaArrow(l.delta_pct)} {fmtPct(l.delta_pct)}
                  </span>
                </div>
              )
            })}
          </div>
          {/* A3 蓄水专项 */}
          {(data?.a3_cover != null || data?.a3_inflow_rate != null) && (
            <div className="flex items-center gap-4 pt-2 border-t border-dashed border-claude-borderSoft dark:border-claude-borderSoftDark text-[11px]">
              <span className="text-claude-textWeak dark:text-claude-textWeakDark">A3 蓄水:</span>
              {data?.a3_cover != null && <span className="text-claude-textSoft dark:text-claude-textSoftDark">覆盖率 {fmtMetric(data.a3_cover, '%')}</span>}
              {data?.a3_inflow_rate != null && <span className="text-claude-textSoft dark:text-claude-textSoftDark">流入率 {fmtMetric(data.a3_inflow_rate, '%')}</span>}
            </div>
          )}
        </div>
      )}
    </ChartCard>
  )
}
