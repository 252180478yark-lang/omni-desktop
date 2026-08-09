// src/renderer/hooks/useAnalyticsControls.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 全局控件状态 (时间窗 + 维度筛选).
//
// renderer 持有 SoT. 改了任意控件 → context value 变 → 订阅的图自己 refetch.
// 用 Provider 包 AnalysisView, 各图用 useAnalyticsControls() 拿 range/filter.
import { createContext, useContext, useState, useMemo, useCallback, type ReactNode } from 'react'
import type {
  AnalyticsRange, AnalyticsRangePreset, AnalyticsFilter, AnalyticsQueryArg,
  AnalyticsDimensionsResult,
} from '@shared/types'

interface AnalyticsControlsValue {
  range: AnalyticsRange
  filter: AnalyticsFilter
  // 合成 query 入参 (range+filter), 给取数 IPC 直接传
  queryArg: AnalyticsQueryArg
  // 给 useEffect 依赖用的稳定 key (range+filter+refreshNonce 任一变就变)
  depKey: string
  // 手动刷新: bumpRefresh() 让 nonce +1 → depKey 变 → 所有订阅图 refetch
  refreshNonce: number
  bumpRefresh: () => void
  setPreset: (p: AnalyticsRangePreset) => void
  setCustomRange: (start: string, end: string) => void
  setFilter: (patch: Partial<AnalyticsFilter>) => void
  resetFilter: () => void
  dimensions: AnalyticsDimensionsResult | null
  setDimensions: (d: AnalyticsDimensionsResult | null) => void
}

const Ctx = createContext<AnalyticsControlsValue | null>(null)

export function AnalyticsControlsProvider({ children }: { children: ReactNode }) {
  const [range, setRange] = useState<AnalyticsRange>({ preset: '30d' })
  const [filter, setFilterState] = useState<AnalyticsFilter>({ platform: 'douyin' })
  const [dimensions, setDimensions] = useState<AnalyticsDimensionsResult | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const bumpRefresh = useCallback(() => setRefreshNonce((n) => n + 1), [])

  const setPreset = useCallback((p: AnalyticsRangePreset) => {
    setRange((prev) => (p === 'custom' ? { ...prev, preset: 'custom' } : { preset: p }))
  }, [])
  const setCustomRange = useCallback((start: string, end: string) => {
    setRange({ preset: 'custom', start, end })
  }, [])
  const setFilter = useCallback((patch: Partial<AnalyticsFilter>) => {
    setFilterState((prev) => {
      const next = { ...prev, ...patch }
      // 空字符串 = 清掉该维度 (回全局)
      for (const k of Object.keys(patch) as (keyof AnalyticsFilter)[]) {
        if (patch[k] === '' || patch[k] == null) delete next[k]
      }
      // platform 永远保留 (默认 douyin)
      if (!next.platform) next.platform = 'douyin'
      return next
    })
  }, [])
  const resetFilter = useCallback(() => setFilterState({ platform: filter.platform || 'douyin' }), [filter.platform])

  const value = useMemo<AnalyticsControlsValue>(() => {
    const queryArg: AnalyticsQueryArg = { range, filter }
    const depKey = JSON.stringify({ range, filter, refreshNonce })
    return {
      range, filter, queryArg, depKey,
      refreshNonce, bumpRefresh,
      setPreset, setCustomRange, setFilter, resetFilter,
      dimensions, setDimensions,
    }
  }, [range, filter, refreshNonce, bumpRefresh, dimensions, setPreset, setCustomRange, setFilter, resetFilter])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAnalyticsControls(): AnalyticsControlsValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAnalyticsControls must be used within AnalyticsControlsProvider')
  return v
}
