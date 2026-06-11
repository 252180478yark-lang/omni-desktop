// src/renderer/components/analysis/NlQueryBar.tsx
//
// 口语问数常驻细条 (GlobalControls 下方, 全 face 常驻).
// input 回车 → window.api.analytics.nlQuery (IPC → KE /api/v1/mcp/analysis/nl-query
// → query_metric_nl 确定性查 mvp_daily_metric). 结果区可关闭:
//   - answer 简述文本
//   - table 形如 日期+数值 → 小型 LineChart (高 160)
//   - 解析失败返候选指标清单 (单列表) → chips, 点击把指标名填回 input
//   - 其他表结构 → 兜底小表格
import { useMemo, useState } from 'react'
import { Search, X, Loader2 } from 'lucide-react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import type { AnalyticsNlQueryResult } from '@shared/types'
import { SERIES_COLORS, fmtNum } from '@/lib/metric-format'
import { chartTooltipStyle } from '@/lib/chart-theme'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'

type Parsed =
  | { kind: 'series'; points: { date: string; value: number | null }[]; label: string }
  | { kind: 'candidates'; items: string[] }
  | { kind: 'table'; columns: string[]; rows: (string | number | null)[][] }

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?/

export function NlQueryBar() {
  const { queryArg } = useAnalyticsControls()
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<AnalyticsNlQueryResult | null>(null)
  const [open, setOpen] = useState(false)

  const submit = async () => {
    const question = q.trim()
    if (!question || loading) return
    setLoading(true)
    setOpen(true)
    try {
      // 跟着全局时间窗/筛选走 (问句里说了窗口时 KE 解析以问句为准)
      const r = await window.api.analytics.nlQuery({ question, range: queryArg.range, filter: queryArg.filter })
      setResult(r)
    } catch (e) {
      setResult({ ok: false, error: 'ipc_error', detail: (e as Error).message })
    } finally {
      setLoading(false)
    }
  }

  // table → 序列图 / 候选 chips / 兜底小表
  const parsed = useMemo<Parsed | null>(() => {
    const t = result?.table
    if (!t || !t.columns.length || !t.rows.length) return null
    const cols = t.columns
    // 日期列: 列名像 date, 或该列值像 YYYY-MM(-DD)
    let dateIdx = cols.findIndex((c) => /date|日期|day|时间/i.test(c))
    if (dateIdx < 0) {
      dateIdx = cols.findIndex((_, i) =>
        t.rows.every((r) => typeof r[i] === 'string' && DATE_RE.test(r[i] as string)))
    }
    // 数值列: 第一个 (非日期) 存在 number 值的列
    let valueIdx = -1
    for (let i = 0; i < cols.length; i++) {
      if (i === dateIdx) continue
      if (t.rows.some((r) => typeof r[i] === 'number')) { valueIdx = i; break }
    }
    if (dateIdx >= 0 && valueIdx >= 0) {
      return {
        kind: 'series',
        label: cols[valueIdx],
        points: t.rows.map((r) => ({
          date: String(r[dateIdx] ?? ''),
          value: typeof r[valueIdx] === 'number' ? (r[valueIdx] as number) : null,
        })),
      }
    }
    // 单列字符串表 = 候选指标清单 (query_metric_nl 没听出指标时返)
    if (cols.length === 1) {
      return { kind: 'candidates', items: t.rows.map((r) => String(r[0] ?? '')).filter(Boolean) }
    }
    return { kind: 'table', columns: cols, rows: t.rows }
  }, [result])

  // 比率序列 (0-1 存储口径) → ×100 加 % 展示, 否则 fmtNum 会把 0.023 显成 0
  const isRateSeries = useMemo(() => {
    if (parsed?.kind !== 'series') return false
    if (/率|占比|份额|渗透|sov/i.test(parsed.label)) return true
    const vals = parsed.points.map((p) => p.value).filter((v): v is number => v != null)
    return vals.length > 0 && vals.every((v) => Math.abs(v) <= 1) && vals.some((v) => v !== 0 && Math.abs(v) < 1)
  }, [parsed])
  const fmtVal = (v: number) => (isRateSeries ? `${(v * 100).toFixed(2)}%` : fmtNum(v))

  const errText = result && !result.ok
    ? result.error === 'ke_unreachable' ? 'KE 服务不可达'
      : result.error === 'not_ready' ? '问数服务未就绪'
        : (result.detail || result.error || '查询失败')
    : null

  return (
    <div className="shrink-0 px-4 py-2 border-b border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark">
      <div className="flex items-center gap-2">
        <Search className="w-3.5 h-3.5 shrink-0 text-claude-textWeak dark:text-claude-textWeakDark" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit() }}
          placeholder="问数：如 最近 gmv 走势 / 近 7 天转化率"
          className="flex-1 min-w-0 bg-transparent text-[12px] outline-none text-claude-text dark:text-claude-textDark placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark"
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={loading || !q.trim()}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-claude-md bg-claude-accent text-white disabled:opacity-40"
        >
          {loading && <Loader2 className="w-3 h-3 animate-spin" />}
          {loading ? '查询中…' : '问数'}
        </button>
      </div>

      {open && (loading || result) && (
        <div className="relative mt-2 rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark p-3">
          <button
            type="button"
            onClick={() => { setOpen(false); setResult(null) }}
            className="absolute top-2 right-2 p-1 rounded text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
            title="关闭"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          {loading ? (
            <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">查询中…</div>
          ) : errText ? (
            <div className="text-[11px] text-claude-error pr-6">{errText}</div>
          ) : (
            <div className="space-y-2 pr-6">
              {result?.answer && (
                <div className="text-[12px] text-claude-text dark:text-claude-textDark whitespace-pre-wrap">{result.answer}</div>
              )}
              {parsed?.kind === 'series' && (
                <div style={{ height: 160 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={parsed.points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10, fill: '#7a7a7a' }}
                        tickFormatter={(d: string) => String(d).slice(5)}
                        stroke="#a3a3a3"
                      />
                      <YAxis tick={{ fontSize: 10, fill: '#7a7a7a' }} stroke="#a3a3a3" width={52} tickFormatter={(v: number) => fmtVal(v)} />
                      <Tooltip
                        contentStyle={chartTooltipStyle()}
                        labelFormatter={(d) => `日期 ${d}`}
                        formatter={(v) => [fmtVal(v as number), parsed.label]}
                      />
                      <Line type="monotone" dataKey="value" stroke={SERIES_COLORS[0]} strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} connectNulls />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {parsed?.kind === 'candidates' && (
                <div className="flex flex-wrap gap-1.5">
                  {parsed.items.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setQ(m)}
                      className="px-2 py-0.5 text-[11px] rounded-full border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
                      title="点击填回输入框"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
              {parsed?.kind === 'table' && (
                <div className="overflow-x-auto">
                  <table className="text-[11px] whitespace-nowrap">
                    <thead>
                      <tr className="text-left text-claude-textWeak dark:text-claude-textWeakDark border-b border-claude-borderSoft dark:border-claude-borderSoftDark">
                        {parsed.columns.map((c) => <th key={c} className="py-1 pr-4 font-medium">{c}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {parsed.rows.slice(0, 30).map((r, i) => (
                        <tr key={i} className="text-claude-text dark:text-claude-textDark">
                          {r.map((cell, j) => <td key={j} className="py-0.5 pr-4 tabular-nums">{cell ?? '—'}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!result?.answer && !parsed && (
                <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">没有返回内容</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
