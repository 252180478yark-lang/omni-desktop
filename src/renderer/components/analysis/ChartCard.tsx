// src/renderer/components/analysis/ChartCard.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 通用卡片外壳.
//   - 可放大: 点 ⛶ 全屏模态 (Esc / 点遮罩关)
//   - 可缩小: 点 ▾ 折叠收起 body (只留标题条)
//   - 可下钻: detail slot (老板点"展开"按钮显内嵌细节, 如日序列/拆维度/单条明细)
//   - 角标: as_of 新鲜度 (FreshnessBadge) + 自定义 right slot
//
// 每个图表/表格/文本框都包这个壳, 满足"可缩放+可展开"的硬要求.
import { useState, useEffect, type ReactNode } from 'react'
import { Maximize2, Minimize2, ChevronDown, ChevronRight, X } from 'lucide-react'
import { FreshnessBadge } from './FreshnessBadge'
import { cn } from '@/lib/cn'

interface Props {
  title: string
  subtitle?: string
  asOf?: string | null
  // 右上角额外控件 (指标切换 chip 等)
  headerRight?: ReactNode
  // 内嵌下钻细节 (有则显"展开"按钮; 点开在 body 下方插入)
  detail?: ReactNode
  detailLabel?: string
  children: ReactNode
  className?: string
  // 默认折叠态
  defaultCollapsed?: boolean
  // 全屏时给更大高度 (默认 body 用自身高度)
}

export function ChartCard({
  title, subtitle, asOf, headerRight, detail, detailLabel = '展开明细',
  children, className, defaultCollapsed = false,
}: Props) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [zoomed, setZoomed] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)

  // 全屏时 Esc 关闭
  useEffect(() => {
    if (!zoomed) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setZoomed(false) }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [zoomed])

  const header = (
    <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-claude-border dark:border-claude-borderDark">
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        className="shrink-0 text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
        title={collapsed ? '展开' : '收起'}
      >
        {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      <div className="min-w-0 flex items-baseline gap-2">
        <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark truncate">{title}</h3>
        {subtitle && (
          <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark truncate">{subtitle}</span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1.5 shrink-0">
        {headerRight}
        {asOf !== undefined && <FreshnessBadge asOf={asOf ?? null} />}
        <button
          type="button"
          onClick={() => setZoomed((z) => !z)}
          className="p-1 rounded text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
          title={zoomed ? '还原' : '放大'}
        >
          {zoomed ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  )

  const body = (
    <div className={cn('p-3.5', zoomed && 'flex-1 overflow-auto')}>
      {children}
      {detail && (
        <div className="mt-3 pt-3 border-t border-dashed border-claude-borderSoft dark:border-claude-borderSoftDark">
          <button
            type="button"
            onClick={() => setDetailOpen((o) => !o)}
            className="inline-flex items-center gap-1 text-[11px] text-claude-accent dark:text-claude-accentDark hover:underline"
          >
            {detailOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            {detailLabel}
          </button>
          {detailOpen && <div className="mt-2">{detail}</div>}
        </div>
      )}
    </div>
  )

  if (zoomed) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" onClick={() => setZoomed(false)}>
        <div
          className="w-full max-w-5xl h-[85vh] flex flex-col rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2 px-4 py-3 border-b border-claude-border dark:border-claude-borderDark">
            <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">{title}</h3>
            {subtitle && <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">{subtitle}</span>}
            <div className="ml-auto flex items-center gap-1.5">
              {headerRight}
              {asOf !== undefined && <FreshnessBadge asOf={asOf ?? null} />}
              <button
                type="button"
                onClick={() => setZoomed(false)}
                className="p-1 rounded text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
                title="关闭 (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {body}
        </div>
      </div>
    )
  }

  return (
    <div className={cn(
      'rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark',
      className,
    )}>
      {header}
      {!collapsed && body}
    </div>
  )
}
