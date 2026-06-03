// src/renderer/components/analysis/DeepDrilldown.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 无极限下钻 (大盘→平台→品类→SKU).
//
// 一层一层懒加载: 展开 platform 节点才拉它的 category, 展开 category 才拉它的 sku.
// 每节点显 value_sum + 占比条. sku 是叶子. 跟全局 range/filter 走.
import { useEffect, useState, useCallback } from 'react'
import { ChevronRight, ChevronDown, Loader2 } from 'lucide-react'
import type { DrilldownNode, AnalyticsDrilldownDeepArg } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { ChartCard } from './ChartCard'
import { fmtMetric } from '@/lib/metric-format'
import { cn } from '@/lib/cn'

const DRILL_METRICS = [
  { m: 'gmv_paid', label: '支付金额' },
  { m: 'product_click_uv', label: '点击人数' },
  { m: 'product_show_uv', label: '曝光人数' },
  { m: 'buyer_count', label: '买家数' },
]

interface NodeState {
  node: DrilldownNode
  level: 'platform' | 'category' | 'sku'
  parent?: { platform?: string; category?: string }
  open: boolean
  loading: boolean
  children: NodeState[] | null
}

export function DeepDrilldown() {
  const { queryArg, depKey } = useAnalyticsControls()
  const [metric, setMetric] = useState('gmv_paid')
  const [roots, setRoots] = useState<NodeState[]>([])
  const [asOf, setAsOf] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const unit = metric.includes('uv') || metric === 'buyer_count' ? '人' : '元'

  const fetchLevel = useCallback(async (
    level: 'platform' | 'category' | 'sku',
    parent?: { platform?: string; category?: string },
  ): Promise<{ nodes: NodeState[]; asOf: string | null }> => {
    const arg: AnalyticsDrilldownDeepArg = { ...queryArg, metric_name: metric, level, parent }
    const r = await window.api.analytics.drilldownDeep(arg)
    const nodes = (r.nodes || []).map((n) => ({
      node: n, level, parent, open: false, loading: false, children: null,
    }))
    return { nodes, asOf: r.as_of }
  }, [queryArg, metric])

  // 根层: 从 platform 起
  useEffect(() => {
    let alive = true
    setLoading(true)
    fetchLevel('platform').then(({ nodes, asOf }) => {
      if (!alive) return
      setRoots(nodes)
      setAsOf(asOf)
    }).catch(() => { if (alive) setRoots([]) }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [depKey, metric, fetchLevel])

  // 递归 toggle: 展开时懒加载下一层
  const toggle = useCallback(async (path: number[]) => {
    const childLevel = (l: string): 'category' | 'sku' => (l === 'platform' ? 'category' : 'sku')
    const update = (list: NodeState[], depth: number): NodeState[] => list.map((ns, i) => {
      if (i !== path[depth]) return ns
      if (depth === path.length - 1) {
        // 目标节点: toggle open
        if (ns.level === 'sku') return ns // 叶子不展开
        const nextOpen = !ns.open
        if (nextOpen && ns.children == null) {
          // 触发加载
          const parent = ns.level === 'platform'
            ? { platform: ns.node.key }
            : { platform: ns.parent?.platform, category: ns.node.key }
          fetchLevel(childLevel(ns.level), parent).then(({ nodes }) => {
            setRoots((cur) => setChildren(cur, path, nodes))
          }).catch(() => setRoots((cur) => setChildren(cur, path, [])))
          return { ...ns, open: true, loading: true }
        }
        return { ...ns, open: nextOpen }
      }
      return { ...ns, children: ns.children ? update(ns.children, depth + 1) : ns.children }
    })
    setRoots((cur) => update(cur, 0))
  }, [fetchLevel])

  const right = (
    <select
      value={metric}
      onChange={(e) => setMetric(e.target.value)}
      className="px-1.5 py-0.5 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
    >
      {DRILL_METRICS.map((d) => <option key={d.m} value={d.m}>{d.label}</option>)}
    </select>
  )

  return (
    <ChartCard title="下钻分析" subtitle="平台 → 品类 → SKU" asOf={asOf} headerRight={right}>
      {loading && roots.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : roots.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无可下钻数据</div>
      ) : (
        <div className="space-y-0.5">
          {roots.map((ns, i) => (
            <DrillRow key={ns.node.key} ns={ns} path={[i]} depth={0} unit={unit} onToggle={toggle} />
          ))}
        </div>
      )}
    </ChartCard>
  )
}

// 把 path 指向的节点的 children 设上 (loading=false)
function setChildren(list: NodeState[], path: number[], children: NodeState[]): NodeState[] {
  return list.map((ns, i) => {
    if (i !== path[0]) return ns
    if (path.length === 1) return { ...ns, loading: false, children }
    return { ...ns, children: ns.children ? setChildren(ns.children, path.slice(1), children) : ns.children }
  })
}

function DrillRow({
  ns, path, depth, unit, onToggle,
}: {
  ns: NodeState; path: number[]; depth: number; unit: string
  onToggle: (path: number[]) => void
}) {
  const isLeaf = ns.level === 'sku'
  return (
    <div>
      <div
        className={cn(
          'flex items-center gap-1.5 py-1 rounded hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark cursor-default',
          !isLeaf && 'cursor-pointer',
        )}
        style={{ paddingLeft: depth * 16 + 4 }}
        onClick={() => { if (!isLeaf) onToggle(path) }}
      >
        <span className="w-3.5 shrink-0 text-claude-textWeak dark:text-claude-textWeakDark">
          {isLeaf ? null : ns.loading ? <Loader2 className="w-3 h-3 animate-spin" /> : ns.open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </span>
        <span className="flex-1 min-w-0 text-[12px] text-claude-text dark:text-claude-textDark truncate" title={ns.node.label}>
          {ns.node.label}
        </span>
        {/* 占比条 */}
        <div className="w-20 shrink-0 h-1.5 rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark overflow-hidden">
          <div className="h-full rounded-full bg-claude-accent/70" style={{ width: `${Math.max(2, ns.node.share * 100)}%` }} />
        </div>
        <span className="w-10 shrink-0 text-right text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">{(ns.node.share * 100).toFixed(0)}%</span>
        <span className="w-20 shrink-0 text-right text-[11px] tabular-nums text-claude-textSoft dark:text-claude-textSoftDark">
          {fmtMetric(ns.node.value_sum, unit)}
        </span>
      </div>
      {ns.open && ns.children && ns.children.map((c, i) => (
        <DrillRow key={c.node.key} ns={c} path={[...path, i]} depth={depth + 1} unit={unit} onToggle={onToggle} />
      ))}
      {ns.open && ns.children && ns.children.length === 0 && (
        <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark" style={{ paddingLeft: (depth + 1) * 16 + 24 }}>无下层数据</div>
      )}
    </div>
  )
}
