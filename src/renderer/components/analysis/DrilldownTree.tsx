// src/renderer/components/analysis/DrilldownTree.tsx
//
// 原生分析界面 MVP (蓝图 §6): 平台→品类→sku 下钻树 (一层一层展开).
// 数据源 v_metric_rollup (先抖音). 顶部可切指标. 每节点显 value_sum + 占比条.
import { useState } from 'react'
import { ChevronRight, ChevronDown } from 'lucide-react'
import type { AnalyticsDrilldownResult } from '@shared/types'
import { FreshnessBadge } from './FreshnessBadge'
import { cn } from '@/lib/cn'

const METRIC_LABELS: Record<string, string> = {
  gmv_paid: '支付金额',
  orders: '订单数',
  buyers: '买家数',
  customer_price: '客单价',
  marketing_gmv: '营销 GMV',
}
const metricLabel = (m: string) => METRIC_LABELS[m] || m

// 老板可切的下钻指标 (v_metric_rollup 当前主要有 gmv_paid / orders)
const DRILL_METRICS = ['gmv_paid', 'orders']

const fmt = (n: number) => {
  if (Math.abs(n) >= 10000) return (n / 10000).toFixed(1) + '万'
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
}

interface Props {
  data: AnalyticsDrilldownResult | null
  metric: string
  days: number
  loading?: boolean
  onChangeMetric: (m: string) => void
}

export function DrilldownTree({ data, metric, days, loading, onChangeMetric }: Props) {
  const [openPlat, setOpenPlat] = useState<Set<string>>(new Set())
  const [openCat, setOpenCat] = useState<Set<string>>(new Set())

  const togglePlat = (k: string) =>
    setOpenPlat((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n })
  const toggleCat = (k: string) =>
    setOpenCat((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n })

  const platforms = data?.platforms || []
  const grandTotal = platforms.reduce((s, p) => s + p.value_sum, 0) || 1

  return (
    <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-4">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">
          下钻分析
        </h3>
        <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
          平台 → 品类 → SKU · 近 {days} 天
        </span>
        <FreshnessBadge asOf={data?.as_of ?? null} className="ml-auto" />
      </div>

      {/* 指标切换 chip */}
      <div className="flex gap-1.5 mb-3">
        {DRILL_METRICS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onChangeMetric(m)}
            className={cn(
              'px-2.5 py-0.5 text-[11px] rounded-full border transition-colors',
              metric === m
                ? 'bg-claude-accent dark:bg-claude-accentDark text-white border-transparent'
                : 'bg-claude-bg dark:bg-claude-bgDark border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark',
            )}
          >
            {metricLabel(m)}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : platforms.length === 0 ? (
        <div className="py-8 flex flex-col items-center gap-1 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
          <span>近 {days} 天暂无 {metricLabel(metric)} 数据</span>
          <span className="text-[10px]">先去跑罗盘 runbook 抓新数据</span>
        </div>
      ) : (
        <div className="space-y-1">
          {platforms.map((p) => {
            const pKey = p.platform
            const pOpen = openPlat.has(pKey)
            const pPct = (p.value_sum / grandTotal) * 100
            return (
              <div key={pKey}>
                <Row
                  level={0}
                  open={pOpen}
                  hasChildren={p.categories.length > 0}
                  label={p.platform}
                  value={p.value_sum}
                  pct={pPct}
                  onToggle={() => togglePlat(pKey)}
                />
                {pOpen && p.categories.map((c) => {
                  const cKey = `${pKey}::${c.category}`
                  const cOpen = openCat.has(cKey)
                  const cPct = (c.value_sum / (p.value_sum || 1)) * 100
                  return (
                    <div key={cKey}>
                      <Row
                        level={1}
                        open={cOpen}
                        hasChildren={c.skus.length > 0}
                        label={c.category}
                        sub={`${c.skus.length} 个 SKU`}
                        value={c.value_sum}
                        pct={cPct}
                        onToggle={() => toggleCat(cKey)}
                      />
                      {cOpen && c.skus.map((s) => {
                        const sPct = (s.value_sum / (c.value_sum || 1)) * 100
                        return (
                          <Row
                            key={s.sku_id}
                            level={2}
                            open={false}
                            hasChildren={false}
                            label={s.sku_name || s.sku_id}
                            sub={s.sku_id}
                            value={s.value_sum}
                            pct={sPct}
                          />
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Row({ level, open, hasChildren, label, sub, value, pct, onToggle }: {
  level: 0 | 1 | 2
  open: boolean
  hasChildren: boolean
  label: string
  sub?: string
  value: number
  pct: number
  onToggle?: () => void
}) {
  const indent = level * 16
  const Comp = hasChildren ? 'button' : 'div'
  return (
    <Comp
      type={hasChildren ? 'button' : undefined}
      onClick={hasChildren ? onToggle : undefined}
      className={cn(
        'w-full flex items-center gap-2 rounded-claude-sm px-2 py-1.5 text-left',
        hasChildren && 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark cursor-pointer',
        level === 0 && 'font-medium',
      )}
      style={{ paddingLeft: 8 + indent }}
    >
      <span className="w-3.5 shrink-0 flex items-center justify-center text-claude-textWeak">
        {hasChildren ? (open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />) : null}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className={cn(
            'truncate',
            level === 0 ? 'text-xs text-claude-text dark:text-claude-textDark'
              : 'text-[11.5px] text-claude-textSoft dark:text-claude-textSoftDark',
          )}>
            {label}
          </span>
          {sub && (
            <span className="text-[9.5px] text-claude-textWeak dark:text-claude-textWeakDark shrink-0">
              {sub}
            </span>
          )}
        </div>
        {/* 占比条 */}
        <div className="mt-1 h-1 rounded-full bg-claude-bg dark:bg-claude-bgDark overflow-hidden">
          <div
            className="h-full rounded-full bg-claude-accent/60 dark:bg-claude-accentDark/60"
            style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
          />
        </div>
      </div>
      <span className="text-[11px] font-medium text-claude-text dark:text-claude-textDark shrink-0 tabular-nums">
        {fmt(value)}
      </span>
      <span className="text-[9.5px] text-claude-textWeak dark:text-claude-textWeakDark shrink-0 w-10 text-right tabular-nums">
        {pct.toFixed(0)}%
      </span>
    </Comp>
  )
}
