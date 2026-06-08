// src/renderer/components/analysis/CrowdBig8Chart.tsx
//
// 桌面分析面 BI 2.0 炫图 (2026-06-04): 八大人群 × 5A 阶段 堆叠柱 (操盘手面人群).
//
// 数据源: mvp_crowd_big8_profile (云图 getAudienceAssetBig8Profile)。三维快照:
//   stage_idx(0-5 原始数字, 不猜A标) × big8_name(8 人群) × profile_type(self/compete/top..)。
// 画法: x=八大人群, 每根柱按 stage_idx 堆叠, 高度=cover_cnt → 一眼看"哪类人主要卡在哪个阶段"。
// 口径: cover_cnt self 万级 vs 同行百万级量纲不可混算 → 一次只画一个 profile_type。
import { useEffect, useMemo, useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
} from 'recharts'
import type { AnalyticsDimResult } from '@shared/types'
import { ChartCard } from './ChartCard'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}

const PROFILE_TYPES = [
  { key: 'self', label: '本店' },
  { key: 'compete', label: '竞品' },
  { key: 'top5', label: '头部5' },
  { key: 'top20', label: '头部20' },
  { key: 'top50', label: '头部50' },
  { key: 'top100', label: '头部100' },
  { key: 'avg', label: '行业均值' },
]

interface PivotRow { crowd: string; total: number; [stageKey: string]: number | string }

export function CrowdBig8Chart() {
  const [profile, setProfile] = useState('self')
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .dim({ table: 'mvp_crowd_big8_profile', latestOnly: true, limit: 500, where: { profile_type: profile } })
      .then((r) => { if (alive) setRes(r) })
      .catch(() => { if (alive) setRes(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [profile])

  const rows = res?.rows || []
  const asOf = (rows[0]?.date as string) || null

  // 透视: distinct stage_idx (排序) + 每 big8_name 一行, 每 stage 一列 cover_cnt
  const { data, stages } = useMemo(() => {
    const stageSet = new Set<number>()
    const labelOf = new Map<number, string>()
    const byCrowd = new Map<string, PivotRow>()
    for (const r of rows) {
      const crowd = (r.big8_name as string) || '—'
      const idx = num(r.stage_idx)
      const cnt = num(r.cover_cnt)
      stageSet.add(idx)
      if (!labelOf.has(idx)) {
        const lbl = (r.stage_label as string) || ''
        labelOf.set(idx, lbl && lbl.trim() ? lbl.trim() : `阶段${idx}`)
      }
      let row = byCrowd.get(crowd)
      if (!row) { row = { crowd, total: 0 }; byCrowd.set(crowd, row) }
      row[`s${idx}`] = num(row[`s${idx}`]) + cnt
      row.total += cnt
    }
    const stageList = Array.from(stageSet).sort((a, b) => a - b)
      .map((idx) => ({ idx, key: `s${idx}`, label: labelOf.get(idx) || `阶段${idx}` }))
    // 缺位补 0, 让堆叠不断层
    const dataArr = Array.from(byCrowd.values()).map((row) => {
      for (const s of stageList) if (row[s.key] == null) row[s.key] = 0
      return row
    }).sort((a, b) => b.total - a.total)
    return { data: dataArr, stages: stageList }
  }, [rows])

  const right = (
    <select
      value={profile}
      onChange={(e) => setProfile(e.target.value)}
      className="px-1.5 py-0.5 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
    >
      {PROFILE_TYPES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
    </select>
  )

  const legend = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-claude-textSoft dark:text-claude-textSoftDark">
      {stages.map((s, i) => (
        <span key={s.key} className="inline-flex items-center gap-1">
          <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: SERIES_COLORS[i % SERIES_COLORS.length] }} />
          {s.label}
        </span>
      ))}
    </div>
  )

  return (
    <ChartCard
      title="八大人群 × 5A 阶段"
      subtitle="人群资产堆叠 · 阶段按原始 0-5 标号"
      asOf={asOf}
      headerRight={right}
    >
      {loading && !res ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : data.length === 0 ? (
        <div className="h-64 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
          {profile === 'self' ? '暂无人群画像数据（落库后刷新）' : '该口径暂无数据，试试切回本店/均值'}
        </div>
      ) : (
        <div className="space-y-2">
          {legend}
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                <XAxis dataKey="crowd" tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" interval={0} angle={-20} textAnchor="end" height={48} />
                <YAxis tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" width={40} tickFormatter={(v: number) => fmtNum(v)} />
                <Tooltip
                  contentStyle={{ fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#ffffff', color: '#2c2c2c' }}
                  formatter={(v, n) => {
                    const s = stages.find((x) => x.key === n)
                    return [fmtNum(v as number) + ' 人', s?.label || String(n)]
                  }}
                />
                {stages.map((s, i) => (
                  <Bar key={s.key} dataKey={s.key} stackId="a" fill={SERIES_COLORS[i % SERIES_COLORS.length]}
                    radius={i === stages.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark px-1">
            stage_idx 为云图原始 0-5 标号（A 标待与后台 UI 比对，未臆断）
          </div>
        </div>
      )}
    </ChartCard>
  )
}
