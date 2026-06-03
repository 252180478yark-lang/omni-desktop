// src/renderer/components/analysis/AssetPerfTable.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 投后表现表 (操盘手面变化/投后).
// "哪套内容真带货" — pipeline.assets ad_metrics 按 ROI 排. 点 asset 可链到血缘 (对话里查).
import { useEffect, useState } from 'react'
import type { AssetPerfRow } from '@shared/types'
import { ChartCard } from './ChartCard'
import { fmtNum, fmtPct } from '@/lib/metric-format'

export function AssetPerfTable() {
  const [rows, setRows] = useState<AssetPerfRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.analytics
      .assetPerf({ limit: 30 })
      .then((r) => { if (alive) setRows(r.rows || []) })
      .catch(() => { if (alive) setRows([]) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  return (
    <ChartCard title="投后表现" subtitle="哪套内容真带货 · 按 ROI 排">
      {loading && rows.length === 0 ? (
        <div className="h-40 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">加载中...</div>
      ) : rows.length === 0 ? (
        <div className="h-40 flex flex-col items-center justify-center gap-1 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
          <span>还没有投后回传数据</span>
          <span className="text-[10px]">投放后用 record_ad_metrics 把 ROI/GMV 写回素材血缘</span>
        </div>
      ) : (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-[11px]">
            <thead className="sticky top-0 bg-claude-card dark:bg-claude-cardDark text-claude-textWeak dark:text-claude-textWeakDark">
              <tr className="text-left">
                <th className="font-normal py-1.5">SKU / 素材</th>
                <th className="font-normal py-1.5">类型</th>
                <th className="font-normal py-1.5 text-right">ROI</th>
                <th className="font-normal py-1.5 text-right">GMV</th>
                <th className="font-normal py-1.5 text-right">完播率</th>
                <th className="font-normal py-1.5 text-right">点击率</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.asset_id} className="border-t border-claude-borderSoft/50 dark:border-claude-borderSoftDark/50">
                  <td className="py-1.5 text-claude-text dark:text-claude-textDark truncate max-w-[220px]" title={`${r.sku_name || r.sku_id || ''} · asset ${r.asset_id}`}>
                    {r.sku_name || r.sku_id || '—'}
                    <span className="text-claude-textWeak"> · {r.asset_id.slice(0, 8)}</span>
                  </td>
                  <td className="py-1.5 text-claude-textWeak dark:text-claude-textWeakDark">{r.kind || '—'}</td>
                  <td className="py-1.5 text-right tabular-nums font-medium text-claude-text dark:text-claude-textDark">{r.roi != null ? r.roi.toFixed(2) : '—'}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.gmv != null ? '¥' + fmtNum(r.gmv) : '—'}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.completion_rate != null ? fmtPct(r.completion_rate).replace('+', '') : '—'}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.ctr != null ? fmtPct(r.ctr).replace('+', '') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ChartCard>
  )
}
