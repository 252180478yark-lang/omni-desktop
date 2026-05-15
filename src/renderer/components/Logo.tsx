interface Props {
  size?: number
  className?: string
}

/**
 * Gemini 风几何 logo - 4 个不同几何形叠加渐变
 */
export function Logo({ size = 32, className }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="logo-grad-1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#8b5cf6" />
        </linearGradient>
        <linearGradient id="logo-grad-2" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a855f7" />
          <stop offset="100%" stopColor="#ec4899" />
        </linearGradient>
        <linearGradient id="logo-grad-3" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
        <linearGradient id="logo-grad-4" x1="1" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#ec4899" />
          <stop offset="100%" stopColor="#f97316" />
        </linearGradient>
      </defs>
      {/* 左上 圆 */}
      <circle cx="8" cy="8" r="6" fill="url(#logo-grad-1)" />
      {/* 右上 三角 */}
      <polygon points="24,2 30,14 18,14" fill="url(#logo-grad-2)" />
      {/* 左下 六边形 */}
      <polygon points="8,20 13,23 13,29 8,32 3,29 3,23" fill="url(#logo-grad-3)" transform="translate(0,-2)" />
      {/* 右下 菱形 */}
      <polygon points="24,18 30,24 24,30 18,24" fill="url(#logo-grad-4)" />
    </svg>
  )
}
