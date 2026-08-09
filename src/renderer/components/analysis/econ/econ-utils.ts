// src/renderer/components/analysis/econ/econ-utils.ts
//
// 经济账面共用小工具: 金额/比率格式化 (价格类要两位小数, 跟 fmtNum 的万缩写区分) +
// 渠道 code → 中文名. 大金额 (GMV/毛利) 仍用 metric-format 的 fmtMetric.
export function fmtYuan(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return '¥' + n.toFixed(digits)
}

// 0-1 比率 → 百分数 (去尾零: 0.02 → '2%', 0.135 → '13.5%')
export function fmtRatePct(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return +(n * 100).toFixed(1) + '%'
}

const CHANNEL_LABELS: Record<string, string> = {
  tmall: '天猫',
  jd_self: '京东自营',
  jd_pop: '京东POP',
  douyin: '抖音',
}

export function channelLabel(ch: string): string {
  return CHANNEL_LABELS[ch] || ch
}
