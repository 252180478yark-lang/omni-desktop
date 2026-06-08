// src/renderer/components/analysis/ContentEffectPanel.tsx
//
// 桌面分析面 — 内容效果 / 出片产能 (蓝图 §6.1 三层视图之"内容效果", 2026-06-05)。
//
// 读 pipeline schema(matrix→audience→scripts→assets)展现内容引擎产能:
//   产能漏斗 + 脚本/素材类型分布 + 周产能时间线 + 采纳率 + 投后回传覆盖。
// §6.1 第一纪律(每图改变下周动作): 回传覆盖=0 时顶一条"去回传 ROI"提示
//   —— 投后归因(命脉视图)空着的根因就是没回传, 这里直接把缺口推到眼前。
import { useEffect, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LabelList,
} from 'recharts'
import { AlertTriangle, Film } from 'lucide-react'
import type { AnalyticsContentProductionResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'
import { cn } from '@/lib/cn'

export function ContentEffectPanel() {
  const [data, setData] = useState<AnalyticsContentProductionResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .contentProduction()
      .then((r) => { if (alive) setData(r) })
      .catch(() => { if (alive) setData(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const t = data?.totals
  const asOf = data?.as_of ?? null
  const adoptRate = t && t.assets > 0 ? t.assets_adopted / t.assets : null

  if (loading && !data) {
    return <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
  }
  if (!data || !data.ok) {
    return <div className="h-64 flex items-center justify-center text-xs text-claude-warning">内容产能读取失败：{data?.error || '未知'}</div>
  }
  if (t && t.assets === 0 && t.scripts === 0) {
    return <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">还没跑过 sku-pipeline，出片后这里出产能盘点</div>
  }

  return (
    <div className="space-y-4">
      {/* 投后回传缺口提示 (§6.1 第一纪律: 改变下周动作) */}
      {t && t.assets > 0 && t.assets_with_metrics === 0 && (
        <div className="flex items-start gap-2 rounded-claude-lg border border-claude-warning/30 bg-claude-warning/10 px-3.5 py-2.5">
          <AlertTriangle className="w-4 h-4 text-claude-warning shrink-0 mt-0.5" />
          <div className="text-[12px] text-claude-text dark:text-claude-textDark">
            <b>{t.assets} 个素材，0 个回传了投放数据。</b>
            <span className="text-claude-textWeak dark:text-claude-textWeakDark">
              {' '}投后归因（哪套内容真带货）现在是空的——测试投放后用 <code className="px-1 rounded bg-claude-bgSoft dark:bg-claude-bgSoftDark">record_ad_metrics</code> 回传 ROI/GMV/完播率，这块才能点亮。
            </span>
          </div>
        </div>
      )}

      {/* 总览 KPI */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="卖点矩阵" value={t?.matrix_runs ?? 0} icon />
        <Kpi label="脚本" value={t?.scripts ?? 0} sub={`${t?.assets_adopted ?? 0} 已采纳`} />
        <Kpi label="素材总产" value={t?.assets ?? 0} sub={adoptRate != null ? `采纳率 ${(adoptRate * 100).toFixed(0)}%` : undefined} />
        <Kpi label="已回传投放" value={t?.assets_with_metrics ?? 0} sub={t && t.assets > 0 ? `共 ${t.assets} 素材` : undefined} warn={t?.assets_with_metrics === 0} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 产能漏斗 */}
        <ChartCard title="出片产能漏斗" subtitle="卖点矩阵 → 人群 → 脚本 → 素材" asOf={asOf}>
          <BarBlock data={data.funnel.map((s) => ({ name: s.label, value: s.count }))} kind="int" height={170} />
        </ChartCard>
        {/* 周产能时间线 */}
        <ChartCard title="周产能" subtitle="每周出素材数" asOf={asOf}>
          {data.timeline.length === 0 ? (
            <Empty />
          ) : (
            <div style={{ height: 170 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.timeline.map((p) => ({ name: p.week.slice(5), value: p.count }))} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                  <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" width={28} />
                  <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#fff', color: '#2c2c2c' }} formatter={(v) => [`${v} 个`, '素材']} />
                  <Bar dataKey="value" fill={SERIES_COLORS[2]} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: '#7a7a7a' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
        {/* 脚本类型 */}
        <ChartCard title="脚本类型分布" subtitle="6 类创意素材" asOf={asOf}>
          <BarBlock data={data.script_kinds.map((s) => ({ name: s.label, value: s.count, sub: s.adopted }))} kind="int" height={Math.max(120, data.script_kinds.length * 30)} horizontal />
        </ChartCard>
        {/* 素材类型 */}
        <ChartCard title="素材类型分布" subtitle="分镜/定妆/首尾帧/视频" asOf={asOf}>
          <BarBlock data={data.asset_types.map((s) => ({ name: s.label, value: s.count, sub: s.adopted }))} kind="int" height={Math.max(120, data.asset_types.length * 30)} horizontal />
        </ChartCard>
      </div>
    </div>
  )
}

function Kpi({ label, value, sub, warn, icon }: { label: string; value: number; sub?: string; warn?: boolean; icon?: boolean }) {
  return (
    <div className={cn('rounded-claude-lg border bg-claude-card dark:bg-claude-cardDark p-3',
      warn ? 'border-claude-warning/40' : 'border-claude-border dark:border-claude-borderDark')}>
      <div className="flex items-center gap-1 text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
        {icon && <Film className="w-3 h-3" />}{label}
      </div>
      <div className={cn('mt-1 text-xl font-semibold tabular-nums', warn ? 'text-claude-warning' : 'text-claude-text dark:text-claude-textDark')}>{fmtNum(value)}</div>
      {sub && <div className="mt-0.5 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">{sub}</div>}
    </div>
  )
}

function Empty() {
  return <div className="h-[170px] flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">暂无数据</div>
}

// 通用小条形 (纵向漏斗 / 横向类型榜)
function BarBlock({ data, height, horizontal }: {
  data: { name: string; value: number; sub?: number }[]; kind: 'int'; height: number; horizontal?: boolean
}) {
  if (data.length === 0) return <Empty />
  if (horizontal) {
    return (
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 2, right: 40, bottom: 2, left: 2 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#7a7a7a' }} stroke="#d8d4cc" width={72} />
            <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#fff', color: '#2c2c2c' }}
              formatter={(v, _n, p) => [`${v} 个${p?.payload?.sub != null ? ` · ${p.payload.sub} 采纳` : ''}`, '']} />
            <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              {data.map((_d, i) => <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />)}
              <LabelList dataKey="value" position="right" style={{ fontSize: 10, fill: '#7a7a7a' }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    )
  }
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
          <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" />
          <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#d8d4cc" width={32} tickFormatter={(v: number) => fmtNum(v)} />
          <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#fff', color: '#2c2c2c' }} formatter={(v) => [`${v} 个`, '']} />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((_d, i) => <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />)}
            <LabelList dataKey="value" position="top" style={{ fontSize: 10, fill: '#7a7a7a' }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
