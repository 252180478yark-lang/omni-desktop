// src/renderer/lib/metric-format.ts
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 指标格式化工具 (renderer 共用).
//
// 口径约定 (共享契约): 金额已 ÷100 入库 (这里只显示, 不再换算); rate/sov/占比存 0-1
// (UI 展示 ×100 加 %); rank 越小越好. 单位由后端 MetricKpi.unit 决定.

// 大数缩写: 万 / 亿. 小数 1 位.
export function fmtNum(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  if (abs >= 1e8) return (n / 1e8).toFixed(2) + '亿'
  if (abs >= 1e4) return (n / 1e4).toFixed(1) + '万'
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
}

// 按单位格式化一个指标值. unit='%' 时把 0-1 → 百分数.
export function fmtMetric(value: number | null | undefined, unit: string): string {
  if (value == null || !Number.isFinite(value)) return '—'
  if (unit === '%') return (value * 100).toFixed(1) + '%'
  if (unit === '分') return value.toFixed(2) + '分'
  if (unit === '名') return '第' + Math.round(value) + '名'
  if (unit === '名Δ') return (value > 0 ? '+' : '') + Math.round(value) + ' 名'  // 排名变化(delta), 带符号不加"第"
  if (unit === '元') return '¥' + fmtNum(value)
  return fmtNum(value) + (unit || '')
}

// 涨跌百分比格式 (带 +/- 号). pct 是小数 (0.12 = +12.0%).
export function fmtPct(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return '—'
  const sign = pct > 0 ? '+' : ''
  return sign + (pct * 100).toFixed(1) + '%'
}

// 同行分位文案: percentile 0-1 → "超过 73% 同行" / "处于后 27%"
export function fmtPercentile(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return ''
  // benchmark.percentile 列实测混有"排名变动"语义 (可为负) — 越界不渲染, 防"超过 -8% 同行"
  if (pct < 0 || pct > 1) return ''
  const p = Math.round(pct * 100)
  return `超过 ${p}% 同行`
}

// 涨跌色: 正常指标涨=绿跌=红; lower_is_better 指标 (退款率/排名) 翻转.
// 返 tailwind class. delta 是变化方向 (>0 涨, <0 跌, 0/null 中性).
export function deltaColor(delta: number | null | undefined, lowerIsBetter = false): string {
  if (delta == null || delta === 0 || !Number.isFinite(delta)) {
    return 'text-claude-textWeak dark:text-claude-textWeakDark'
  }
  const good = lowerIsBetter ? delta < 0 : delta > 0
  return good ? 'text-claude-success' : 'text-claude-error'
}

// 涨跌箭头字符
export function deltaArrow(delta: number | null | undefined): string {
  if (delta == null || delta === 0 || !Number.isFinite(delta)) return '·'
  return delta > 0 ? '↑' : '↓'
}

// 一组对比明显的配色 (claude 锈橙 + 互补), 给多序列图复用
export const SERIES_COLORS = [
  '#c96442', '#5b8b5b', '#4a78c4', '#c4904a', '#9a5ba8', '#3a9b9b', '#c0584b', '#7a8b3a',
]
