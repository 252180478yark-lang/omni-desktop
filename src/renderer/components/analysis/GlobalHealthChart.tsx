// src/renderer/components/analysis/GlobalHealthChart.tsx
//
// 原生分析界面 MVP (蓝图 §6): 全局健康趋势多指标折线 (recharts, 老板拍板自研图表).
//
// 多指标 y 轴量级差很大 (gmv 几千 vs 评分 4.x), 不强行共轴 — 默认主图只画 gmv_paid
// 等"金额量级"指标; 用 chip 让老板按需切换显示哪几条. 每条线一种 claude 系配色.
import { useState, useMemo } from 'react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import type { MetricSeries } from '@shared/types'
import { FreshnessBadge } from './FreshnessBadge'
import { cn } from '@/lib/cn'

// 指标中文名 (没列到的直接用 metric_name)
const METRIC_LABELS: Record<string, string> = {
  gmv_paid: '支付金额',
  orders: '订单数',
  buyers: '买家数',
  customer_price: '客单价',
  marketing_gmv: '营销 GMV',
  ad_cost_ratio: '广告成本占比',
  refund_amount: '退款金额',
}

// 一组对比明显的配色 (claude 锈橙 + 互补)
const LINE_COLORS = ['#c96442', '#5b8b5b', '#4a78c4', '#c4904a', '#9a5ba8', '#3a9b9b', '#c0584b']

const metricLabel = (m: string) => METRIC_LABELS[m] || m

interface Props {
  series: MetricSeries[]
  days: number
  loading?: boolean
}

export function GlobalHealthChart({ series, days, loading }: Props) {
  // 默认选中前 2 条 (通常 gmv_paid + orders), 老板可点 chip 增减
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  // series 变化时, 若 selected 为空则默认选前 2 条 (避免空图)
  const effectiveSelected = useMemo(() => {
    if (selected.size > 0) return selected
    return new Set(series.slice(0, 2).map((s) => s.metric_name))
  }, [selected, series])

  // 把所有选中序列按 date 合并成 recharts 用的宽表 [{date, gmv_paid, orders, ...}]
  const chartData = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string>>()
    for (const s of series) {
      if (!effectiveSelected.has(s.metric_name)) continue
      for (const p of s.points) {
        let row = byDate.get(p.date)
        if (!row) { row = { date: p.date }; byDate.set(p.date, row) }
        row[s.metric_name] = p.value
      }
    }
    return Array.from(byDate.values()).sort((a, b) =>
      String(a.date).localeCompare(String(b.date)),
    )
  }, [series, effectiveSelected])

  // 整体 freshness 取所有指标里最旧的 as_of (最保守)
  const oldestAsOf = useMemo(() => {
    const valid = series.map((s) => s.as_of).filter((x): x is string => !!x)
    if (valid.length === 0) return null
    return valid.reduce((a, b) => (new Date(a) < new Date(b) ? a : b))
  }, [series])

  const toggle = (m: string) => {
    setSelected((prev) => {
      // 第一次点 chip: 从当前 effective 集合起步, 再 toggle
      const base = prev.size > 0 ? new Set(prev) : new Set(effectiveSelected)
      if (base.has(m)) base.delete(m)
      else base.add(m)
      return base
    })
  }

  return (
    <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark p-4">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">
          全局健康趋势
        </h3>
        <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
          近 {days} 天 · 跨 SKU 汇总
        </span>
        <FreshnessBadge asOf={oldestAsOf} className="ml-auto" />
      </div>

      {/* 指标 chip 选择 */}
      {series.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {series.map((s, i) => {
            const active = effectiveSelected.has(s.metric_name)
            const color = LINE_COLORS[i % LINE_COLORS.length]
            return (
              <button
                key={s.metric_name}
                type="button"
                onClick={() => toggle(s.metric_name)}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] border transition-colors',
                  active
                    ? 'border-transparent text-white'
                    : 'bg-claude-bg dark:bg-claude-bgDark border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark',
                )}
                style={active ? { backgroundColor: color } : undefined}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: active ? 'rgba(255,255,255,0.9)' : color }}
                />
                {metricLabel(s.metric_name)}
              </button>
            )
          })}
        </div>
      )}

      {/* 折线图 */}
      {loading ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
          加载中...
        </div>
      ) : chartData.length === 0 ? (
        <div className="h-64 flex flex-col items-center justify-center gap-1 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
          <span>近 {days} 天暂无指标数据</span>
          <span className="text-[10px]">先去跑罗盘 runbook 抓新数据</span>
        </div>
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e8e6e1" strokeOpacity={0.5} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 10, fill: '#7a7a7a' }}
                tickFormatter={(d: string) => d.slice(5)}
                stroke="#a3a3a3"
              />
              <YAxis tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" width={48} />
              <Tooltip
                contentStyle={{
                  fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1',
                  backgroundColor: '#ffffff', color: '#2c2c2c',
                }}
                labelFormatter={(d) => `日期 ${d}`}
                formatter={(v, name) => [v as number, metricLabel(String(name))]}
              />
              <Legend
                wrapperStyle={{ fontSize: 11 }}
                formatter={(v: string) => metricLabel(v)}
              />
              {series
                .map((s, i) => ({ s, color: LINE_COLORS[i % LINE_COLORS.length] }))
                .filter(({ s }) => effectiveSelected.has(s.metric_name))
                .map(({ s, color }) => (
                  <Line
                    key={s.metric_name}
                    type="monotone"
                    dataKey={s.metric_name}
                    stroke={color}
                    strokeWidth={2}
                    dot={{ r: 2 }}
                    activeDot={{ r: 4 }}
                    connectNulls
                  />
                ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}
