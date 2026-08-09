// src/renderer/lib/chart-theme.ts
//
// recharts 图表主题工具: Tooltip contentStyle 按浅/深色返回对应配色.
// 深色判定读 document.documentElement.classList('dark') (与 Tailwind dark: 变体同源),
// 每次 render 调用即时取值, 主题切换后随下一次 render 生效.
import type { CSSProperties } from 'react'

export function chartTooltipStyle(): CSSProperties {
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  return dark
    ? { fontSize: 11, borderRadius: 8, border: '1px solid #3a3a3a', backgroundColor: '#262624', color: '#e8e6e1' }
    : { fontSize: 11, borderRadius: 8, border: '1px solid #e8e6e1', backgroundColor: '#fff', color: '#2c2c2c' }
}
