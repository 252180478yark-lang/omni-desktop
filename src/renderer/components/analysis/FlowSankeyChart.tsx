// src/renderer/components/analysis/FlowSankeyChart.tsx
//
// 桌面分析面 BI 2.0 炫图 (2026-06-04): 流量来源桑基图 (操盘手面 投放/流量).
//
// 数据源: mvp_flow_source_metric (compass flow_source_detail_v2 + flow_data_v2)。
//   该表混了两套互斥分区, 一次只画一套 (两套是对流量的不同切分, 混算无意义):
//     · entity_type='self_channel' —— 自营各流量源 (单层归因)。只确认落了 pay_ucnt。
//     · entity_type='channel' + 'video' —— 全域渠道→单视频带货 (两层)。
//   关键口径坑(已 live 核): video 子行只落 gmv_paid/pay_cnt/完播率/播放量, **不落 pay_ucnt** →
//   两层桑基必须用 gmv_paid (渠道级+视频级都有); 自营层用 pay_ucnt。故拉两个指标切片。
//
// Recharts 注意(已查 3.8.1 源码): 自定义 node 经 cloneElement 合并我方 props(colors 等保留),
//   但注入的 props 只有 {x,y,width,height,index,payload} —— **无 containerWidth**。故节点的
//   颜色/标签/数值全走我方按 index 传入的 meta[], 不依赖 recharts 的 payload, 标签统一靠右。
import { useEffect, useMemo, useState } from 'react'
import { Sankey, Tooltip, ResponsiveContainer, Layer, Rectangle } from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'
import { cn } from '@/lib/cn'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}

type Rows = AnalyticsDimResult['rows']
interface NodeMeta { color: string; label: string; value: number }
interface SankeyData {
  nodes: { name: string }[]
  links: { source: number; target: number; value: number }[]
  meta: NodeMeta[]
}

// 按 links 回填每个节点的流量值 (非根=入边和; 根=出边和)
function fillValues(meta: NodeMeta[], links: SankeyData['links']): void {
  for (const l of links) meta[l.target].value += l.value
  meta[0].value = links.filter((l) => l.source === 0).reduce((s, l) => s + l.value, 0)
}

// 自营单层: 店铺 → N 流量源 (按 pay_ucnt 支付人数)
function buildSelf(rows: Rows): SankeyData {
  const nodes: { name: string }[] = [{ name: '店铺支付' }]
  const meta: NodeMeta[] = [{ color: '#8a8a8a', label: '店铺支付', value: 0 }]
  const links: SankeyData['links'] = []
  rows
    .map((r) => ({ name: (r.source_channel_name as string) || (r.entity_id as string) || '—', value: num(r.value) }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .forEach((r, i) => {
      const idx = nodes.length
      nodes.push({ name: r.name })
      meta.push({ color: SERIES_COLORS[i % SERIES_COLORS.length], label: r.name, value: 0 })
      links.push({ source: 0, target: idx, value: r.value })
    })
  fillValues(meta, links)
  return { nodes, links, meta }
}

// 全域两层: 店铺 → 渠道(channel) → 单视频(video, 仅 video 渠道下挂), 按 gmv_paid
function buildOverall(rows: Rows): SankeyData {
  const chan = rows.filter((r) => r.entity_type === 'channel')
  const vid = rows.filter((r) => r.entity_type === 'video')
  const nodes: { name: string }[] = [{ name: '店铺成交' }]
  const meta: NodeMeta[] = [{ color: '#8a8a8a', label: '店铺成交', value: 0 }]
  const links: SankeyData['links'] = []
  const chanIdx = new Map<string, number>()
  chan
    .map((r) => ({ code: (r.source_channel_code as string) || '', name: (r.source_channel_name as string) || '—', value: num(r.value) }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .forEach((r, i) => {
      const idx = nodes.length
      nodes.push({ name: r.name })
      meta.push({ color: SERIES_COLORS[i % SERIES_COLORS.length], label: r.name, value: 0 })
      if (r.code) chanIdx.set(r.code, idx)
      links.push({ source: 0, target: idx, value: r.value })
    })
  // video 渠道下挂单视频 top 6
  const videoParent = chanIdx.get('video')
  if (videoParent != null) {
    vid
      .map((r) => ({ name: (r.entity_name as string) || (r.entity_id as string) || '视频', value: num(r.value) }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 6)
      .forEach((r) => {
        const idx = nodes.length
        const short = r.name.length > 14 ? r.name.slice(0, 14) + '…' : r.name
        nodes.push({ name: short })
        meta.push({ color: '#c4a08a', label: short, value: 0 })
        links.push({ source: videoParent, target: idx, value: r.value })
      })
  }
  fillValues(meta, links)
  return { nodes, links, meta }
}

export function FlowSankeyChart() {
  const [selfRes, setSelfRes] = useState<AnalyticsDimResult | null>(null)
  const [overallRes, setOverallRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<'self' | 'overall'>('self')

  useEffect(() => {
    let alive = true
    setLoading(true)
    // self 用 pay_ucnt(支付人数); overall 用 gmv_paid(渠道+视频两级都有) — 单 fetch 同含 channel+video
    Promise.all([
      window.api.analytics.dim({ table: 'mvp_flow_source_metric', latestOnly: true, limit: 500, where: { metric_name: 'pay_ucnt', entity_type: 'self_channel' } }),
      window.api.analytics.dim({ table: 'mvp_flow_source_metric', latestOnly: true, limit: 500, where: { metric_name: 'gmv_paid' } }),
    ])
      .then(([s, o]) => { if (alive) { setSelfRes(s); setOverallRes(o) } })
      .catch(() => { if (alive) { setSelfRes(null); setOverallRes(null) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const selfRows = useMemo(() => selfRes?.rows || [], [selfRes])
  const overallRows = useMemo(() => overallRes?.rows || [], [overallRes])
  const asOf = (selfRows[0]?.stat_date as string) || (overallRows[0]?.stat_date as string) || null

  const hasSelf = selfRows.length > 0
  const hasOverall = overallRows.some((r) => r.entity_type === 'channel')
  // 实际可画的模式 (优先用户选的, 没数据自动回退)
  const effMode: 'self' | 'overall' | null =
    (mode === 'self' && hasSelf) ? 'self'
      : (mode === 'overall' && hasOverall) ? 'overall'
        : hasSelf ? 'self' : hasOverall ? 'overall' : null

  const sankey = useMemo<SankeyData | null>(() => {
    if (effMode === 'self') return buildSelf(selfRows)
    if (effMode === 'overall') return buildOverall(overallRows)
    return null
  }, [effMode, selfRows, overallRows])

  const valid = sankey && sankey.nodes.length >= 2 && sankey.links.length > 0
  const unitWord = effMode === 'overall' ? '元' : '人'

  const right = (hasSelf && hasOverall) ? (
    <div className="inline-flex rounded border border-claude-borderSoft dark:border-claude-borderSoftDark overflow-hidden text-[11px]">
      {([['self', '自营来源'], ['overall', '全域渠道']] as const).map(([k, label]) => (
        <button key={k} type="button" onClick={() => setMode(k)}
          className={cn('px-2 py-0.5 transition-colors',
            effMode === k
              ? 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-text dark:text-claude-textDark'
              : 'text-claude-textWeak dark:text-claude-textWeakDark')}>
          {label}
        </button>
      ))}
    </div>
  ) : undefined

  return (
    <ChartCard
      title="流量来源桑基图"
      subtitle={effMode === 'overall' ? '全域渠道 → 单视频带货 (支付金额)' : '自营流量源构成 (支付人数)'}
      asOf={asOf}
      headerRight={right}
    >
      {loading && !selfRes && !overallRes ? (
        <div className="h-72 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : !valid ? (
        <div className="h-72 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无流量来源数据（落库后或 cookies 失效）</div>
      ) : (
        <div className="space-y-2">
          <div style={{ height: 340 }}>
            <ResponsiveContainer width="100%" height="100%">
              <Sankey
                data={{ nodes: sankey!.nodes, links: sankey!.links }}
                node={<SankeyNode meta={sankey!.meta} unit={unitWord} />}
                link={{ stroke: '#c96442', strokeOpacity: 0.18 }}
                nodePadding={22}
                nodeWidth={12}
                margin={{ top: 12, bottom: 12, left: 8, right: 140 }}
              >
                <Tooltip
                  contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                  formatter={(v) => [
                    effMode === 'overall' ? '¥' + fmtNum(v as number) : fmtNum(v as number) + ' 人',
                    effMode === 'overall' ? '支付金额' : '支付人数',
                  ]}
                />
              </Sankey>
            </ResponsiveContainer>
          </div>
          <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark px-1">
            宽度 = {effMode === 'overall' ? '支付金额' : '支付人数'}；
            {effMode === 'overall' ? '视频渠道仅展开 TOP6 带货视频' : '自营各源单层归因'}
          </div>
        </div>
      )}
    </ChartCard>
  )
}

// recharts (3.8.1) 给自定义 node 注入 x/y/width/height/index/payload (无 containerWidth);
// 颜色/标签/数值全走我方 meta[index], 标签统一画在节点右侧 (留了 margin.right=140).
interface SankeyNodeProps {
  x?: number; y?: number; width?: number; height?: number
  index?: number
  meta?: NodeMeta[]
  unit?: string
}
function SankeyNode(props: SankeyNodeProps) {
  const { x = 0, y = 0, width = 0, height = 0, index = 0, meta = [], unit = '' } = props
  const m = meta[index] || { color: '#9a9a9a', label: '', value: 0 }
  const tx = x + width + 6
  const valStr = unit === '元' ? '¥' + fmtNum(m.value) : fmtNum(m.value) + ' ' + unit
  return (
    <Layer>
      <Rectangle x={x} y={y} width={width} height={height} fill={m.color} fillOpacity={0.92} />
      <text x={tx} y={y + height / 2 - 4} textAnchor="start" fontSize={11} fill="#6a6a6a">{m.label}</text>
      <text x={tx} y={y + height / 2 + 9} textAnchor="start" fontSize={10} fill="#9a9a9a">{valStr}</text>
    </Layer>
  )
}
