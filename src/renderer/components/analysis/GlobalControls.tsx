// src/renderer/components/analysis/GlobalControls.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 顶部全局控件.
//   - 时间窗: 今日 / 7天 / 30天 / 本月 / 自定义
//   - 维度筛选: 平台 / 品类 / SKU (改了 → context 变 → 所有图重切)
// 维度选项从 window.api.analytics.dimensions() 拉 (启动一次, 存 context).
import { useEffect, useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import type { AnalyticsRangePreset } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { cn } from '@/lib/cn'

const PRESETS: { key: AnalyticsRangePreset; label: string }[] = [
  { key: 'today', label: '今日' },
  { key: '7d', label: '7天' },
  { key: '30d', label: '30天' },
  { key: 'this_month', label: '本月' },
  { key: 'custom', label: '自定义' },
]

export function GlobalControls() {
  const {
    range, filter, setPreset, setCustomRange, setFilter, resetFilter,
    dimensions, setDimensions,
  } = useAnalyticsControls()
  const [customStart, setCustomStart] = useState(range.start || '')
  const [customEnd, setCustomEnd] = useState(range.end || '')

  // 维度选项启动拉一次
  useEffect(() => {
    if (dimensions) return
    window.api.analytics.dimensions().then(setDimensions).catch(() => undefined)
  }, [dimensions, setDimensions])

  const hasFilter = !!(filter.category || filter.sku_id)

  return (
    <div className="shrink-0 px-4 py-2.5 border-b border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark">
      <div className="flex items-center gap-3 flex-wrap">
        {/* 时间窗 */}
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark mr-1">时间</span>
          <div className="inline-flex rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark overflow-hidden">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={cn(
                  'px-2.5 py-1 text-[11px] transition-colors',
                  range.preset === p.key
                    ? 'bg-claude-accent text-white'
                    : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          {range.preset === 'custom' && (
            <div className="flex items-center gap-1 ml-1">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-1.5 py-0.5 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
              />
              <span className="text-[11px] text-claude-textWeak">~</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-1.5 py-0.5 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
              />
              <button
                type="button"
                disabled={!customStart || !customEnd}
                onClick={() => setCustomRange(customStart, customEnd)}
                className="px-2 py-0.5 text-[11px] rounded bg-claude-accent text-white disabled:opacity-40"
              >
                应用
              </button>
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-claude-border dark:bg-claude-borderDark" />

        {/* 维度筛选 */}
        <div className="flex items-center gap-2 flex-wrap">
          <SlidersHorizontal className="w-3.5 h-3.5 text-claude-textWeak dark:text-claude-textWeakDark" />
          {/* 品类 */}
          <select
            value={filter.category || ''}
            onChange={(e) => setFilter({ category: e.target.value, sku_id: '' })}
            className="px-2 py-1 text-[11px] rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark max-w-[140px]"
            title="品类筛选"
          >
            <option value="">全部品类</option>
            {(dimensions?.categories || []).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          {/* SKU */}
          <select
            value={filter.sku_id || ''}
            onChange={(e) => setFilter({ sku_id: e.target.value })}
            className="px-2 py-1 text-[11px] rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark max-w-[200px]"
            title="SKU 筛选 (空=全店)"
          >
            <option value="">全店 (汇总)</option>
            {(dimensions?.skus || []).map((s) => (
              <option key={s.sku_id} value={s.sku_id}>
                {s.sku_id}{s.name ? ` · ${s.name.slice(0, 14)}` : ''}
              </option>
            ))}
          </select>
          {hasFilter && (
            <button
              type="button"
              onClick={resetFilter}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-error"
              title="清除筛选"
            >
              <X className="w-3 h-3" /> 清除
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
