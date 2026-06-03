// src/renderer/components/analysis/DimTableCard.tsx
//
// BI 2.0 通用维表卡片：读任意维表 (window.api.analytics.dim) 渲染成表格。
// 一个组件覆盖 14 张维表，列自动格式化 (比率→% / 金额→¥ / 大数→千分位)。
// fail-open：查不到/空表显提示，不崩。
import { useEffect, useState, useCallback } from 'react'
import { RefreshCw, Table2, Maximize2, X } from 'lucide-react'
import type { AnalyticsDimResult } from '@shared/types'
import { cn } from '@/lib/cn'

export interface DimColumn {
  key: string
  label: string
  kind?: 'amount' | 'rate' | 'int' | 'rank' | 'text'  // 决定格式化
}

interface Props {
  table: string
  title: string
  columns: DimColumn[]          // 要显示的列 (子集 + 中文 label + 格式)
  latestOnly?: boolean
  limit?: number
  where?: Record<string, string | number>
  hint?: string                 // 副标题说明
}

const fmt = (v: unknown, kind?: DimColumn['kind']): string => {
  if (v === null || v === undefined || v === '') return '—'
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  if (kind === 'rate' && Number.isFinite(n)) return (n * 100).toFixed(2) + '%'
  if (kind === 'amount' && Number.isFinite(n)) return '¥' + n.toLocaleString(undefined, { maximumFractionDigits: 2 })
  if ((kind === 'int' || kind === 'rank') && Number.isFinite(n)) return Math.round(n).toLocaleString()
  return String(v)
}

export function DimTableCard({ table, title, columns, latestOnly = true, limit = 50, where, hint }: Props) {
  const [res, setRes] = useState<AnalyticsDimResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [zoom, setZoom] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    window.api.analytics
      .dim({ table, latestOnly, limit, where })
      .then(setRes)
      .catch((e) => setRes({ ok: false, table, columns: [], rows: [], error: (e as Error).message }))
      .finally(() => setLoading(false))
  }, [table, latestOnly, limit, where])

  useEffect(() => { load() }, [load])

  const rows = res?.rows || []
  const body = (
    <div className="overflow-auto">
      {res && !res.ok && (
        <div className="text-[11px] text-claude-warning px-2 py-3">读取失败：{res.error}</div>
      )}
      {res?.ok && rows.length === 0 && (
        <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark px-2 py-3 text-center">暂无数据（落库后或换时间窗）</div>
      )}
      {rows.length > 0 && (
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="text-claude-textWeak dark:text-claude-textWeakDark border-b border-claude-borderSoft dark:border-claude-borderSoftDark">
              {columns.map((c) => (
                <th key={c.key} className={cn('px-2 py-1.5 font-medium whitespace-nowrap',
                  c.kind === 'amount' || c.kind === 'int' || c.kind === 'rate' || c.kind === 'rank' ? 'text-right' : 'text-left')}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-b border-claude-borderSoft/40 dark:border-claude-borderSoftDark/40 hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark">
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-2 py-1.5 whitespace-nowrap',
                    c.kind === 'amount' || c.kind === 'int' || c.kind === 'rate' || c.kind === 'rank'
                      ? 'text-right tabular-nums text-claude-text dark:text-claude-textDark'
                      : 'text-left text-claude-textSoft dark:text-claude-textSoftDark max-w-[220px] truncate')}>
                    {fmt(row[c.key], c.kind)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )

  return (
    <>
      <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark">
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-claude-border dark:border-claude-borderDark">
          <Table2 className="w-4 h-4 text-claude-accent dark:text-claude-accentDark" />
          <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">{title}</h3>
          {hint && <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark truncate">{hint}</span>}
          <span className="ml-auto text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">{rows.length} 行</span>
          <button type="button" onClick={load} disabled={loading} className="p-1 text-claude-textWeak hover:text-claude-text disabled:opacity-50">
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
          </button>
          <button type="button" onClick={() => setZoom(true)} className="p-1 text-claude-textWeak hover:text-claude-text">
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="p-2 max-h-[340px] overflow-auto">{body}</div>
      </div>
      {zoom && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-8" onClick={() => setZoom(false)}>
          <div className="bg-claude-card dark:bg-claude-cardDark rounded-claude-lg max-w-5xl w-full max-h-[85vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 px-4 py-3 border-b border-claude-border dark:border-claude-borderDark sticky top-0 bg-claude-card dark:bg-claude-cardDark">
              <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">{title}</h3>
              <button type="button" onClick={() => setZoom(false)} className="ml-auto p-1 text-claude-textWeak hover:text-claude-text"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-3">{body}</div>
          </div>
        </div>
      )}
    </>
  )
}
