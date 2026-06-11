// src/renderer/components/analysis/FunnelChart.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 转化漏斗 (曝光→点击→支付).
// 用横条 + 逐级转化率标注 (recharts FunnelChart 兼容性一般, 自绘横条更稳).
import { useEffect, useState } from 'react'
import type { FunnelStage } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from './ChartCard'
import { fmtNum, fmtPct, SERIES_COLORS } from '@/lib/metric-format'

export function FunnelChart() {
  const { queryArg, depKey } = useAnalyticsControls()
  const [stages, setStages] = useState<FunnelStage[]>([])
  const [asOf, setAsOf] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .funnel(queryArg)
      .then((r) => { if (alive) { setStages(r.stages || []); setAsOf(r.as_of) } })
      .catch(() => { if (alive) setStages([]) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [depKey, queryArg])

  const maxVal = Math.max(1, ...stages.map((s) => s.value ?? 0))

  return (
    <ChartCard title="转化漏斗 (近7天)" subtitle="曝光 → 点击 → 支付 · 罗盘流量来源近7天窗口快照" asOf={asOf}>
      {loading && stages.length === 0 ? (
        <div className="h-40 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : stages.every((s) => s.value == null) ? (
        <div className="h-40 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无漏斗数据</div>
      ) : (
        <div className="space-y-2.5">
          {stages.map((s, i) => {
            const width = s.value != null ? Math.max(4, (s.value / maxVal) * 100) : 4
            const color = SERIES_COLORS[i % SERIES_COLORS.length]
            return (
              <div key={s.key}>
                {/* 逐级转化率 (放在阶段之间) */}
                {i > 0 && s.step_rate != null && (
                  <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark pl-1 mb-1">
                    ↓ 转化 {fmtPct(s.step_rate)}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-[11px] text-claude-textSoft dark:text-claude-textSoftDark text-right">{s.label}</span>
                  <div className="flex-1 h-7 rounded bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden relative">
                    <div className="h-full rounded transition-all" style={{ width: `${width}%`, backgroundColor: color }} />
                    <span className="absolute inset-y-0 left-2 flex items-center text-[11px] font-medium text-claude-text dark:text-claude-textDark">
                      {fmtNum(s.value)}
                    </span>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </ChartCard>
  )
}
