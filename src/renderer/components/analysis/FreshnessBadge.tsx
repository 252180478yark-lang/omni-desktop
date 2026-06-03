// src/renderer/components/analysis/FreshnessBadge.tsx
//
// 原生分析界面 MVP (蓝图 §6): 数据新鲜度小标.
// 显示 as_of (数据最新日) + 相对时间; 超阈值 (默认 24h) 标"陈旧"提示去抓新数据.
import { cn } from '@/lib/cn'

function relativeTime(iso: string): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const min = diff / 60000
  if (min < 1) return '刚刚'
  if (min < 60) return `${Math.floor(min)}分前`
  const h = min / 60
  if (h < 24) return `${Math.floor(h)}小时前`
  const d = h / 24
  if (d < 2) return '昨天'
  if (d < 30) return `${Math.floor(d)}天前`
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

interface Props {
  asOf: string | null
  // 超过这小时数算陈旧 (默认 24h)
  staleHours?: number
  className?: string
  label?: string
}

export function FreshnessBadge({ asOf, staleHours = 24, className, label = '数据' }: Props) {
  if (!asOf) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px]',
          'bg-claude-bg dark:bg-claude-bgDark text-claude-textWeak dark:text-claude-textWeakDark',
          'border border-claude-borderSoft dark:border-claude-borderSoftDark',
          className,
        )}
        title="还没数据"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-claude-textWeak" />
        {label}：无数据
      </span>
    )
  }
  const t = new Date(asOf).getTime()
  const ageH = (Date.now() - t) / 3_600_000
  const stale = ageH > staleHours
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] border',
        stale
          ? 'bg-claude-warning/10 text-claude-warning border-claude-warning/30'
          : 'bg-claude-success/10 text-claude-success border-claude-success/30',
        className,
      )}
      title={`数据最新日 ${asOf}`}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', stale ? 'bg-claude-warning' : 'bg-claude-success')} />
      {label}：{relativeTime(asOf)}{stale && ' · 陈旧'}
    </span>
  )
}
