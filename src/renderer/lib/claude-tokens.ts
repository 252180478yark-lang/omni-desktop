// claude.ai 风格 design tokens (Anthropic 官方配色 + 圆角)
//
// 用法 1: 组件直接读取 (style={{ color: CLAUDE_COLORS.text }})
// 用法 2: Tailwind className (tailwind.config.ts 已注入 claude-* 颜色)
//   - bg-claude-bg / text-claude-text / border-claude-border ...
//   - dark mode: dark:bg-claude-bgDark ...

export const CLAUDE_COLORS = {
  // light mode
  bg: '#fafaf8', // 主背景, 米白略偏暖
  bgSoft: '#f6f5f1', // 次背景 (Sidebar / 状态条)
  card: '#ffffff', // 卡片/消息气泡纯白
  border: '#e8e6e1', // 主分割线
  borderSoft: '#f0eee7', // 次分割线
  text: '#2c2c2c', // 主文本 (深灰非纯黑)
  textSoft: '#7a7a7a', // 次文本 (描述/时间戳)
  textWeak: '#a3a3a3', // 弱文本 (placeholder)
  accent: '#c96442', // 主色, 锈橙红 (Anthropic 招牌)
  accentSoft: '#e8a78a', // 浅色变体
  accentBg: '#fef4ef', // accent 浅底 (hover / 选中)
  success: '#5b8b5b', // tool 完成
  warning: '#c4904a', // human gate 待批
  error: '#c0584b', // tool 错 / 取消

  // dark mode
  bgDark: '#1f1e1c',
  bgSoftDark: '#252422',
  cardDark: '#2c2b29',
  borderDark: '#3a3937',
  borderSoftDark: '#33322f',
  textDark: '#e8e6e1',
  textSoftDark: '#a3a09b',
  textWeakDark: '#6b6864',
  accentDark: '#d97757', // 略亮一档保证对比度
  accentSoftDark: '#a85a3d',
  accentBgDark: '#3d251a',
} as const

export const CLAUDE_RADIUS = {
  sm: '6px',
  md: '10px',
  lg: '14px',
  xl: '20px',
} as const

export type ClaudeColor = keyof typeof CLAUDE_COLORS
export type ClaudeRadius = keyof typeof CLAUDE_RADIUS
