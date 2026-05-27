import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/cn'

interface Props {
  src: string
  alt?: string
  onClose: () => void
}

/**
 * 切片 4: 全屏图片预览 (React portal 到 document.body, 不污染消息流 DOM 树).
 *
 * - backdrop bg-black/85 半透明黑
 * - Esc / 点 backdrop / 点右上角 ✕ 关
 * - 图片 max-h-[90vh] max-w-[90vw] object-contain (保比例)
 * - 左下角 alt 文字 (若有)
 */
export function Lightbox({ src, alt, onClose }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  // Esc 关
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 打开时禁止 body 滚动
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // 只在点 backdrop (不是图片) 时关
    if (e.target === containerRef.current) onClose()
  }

  const node = (
    <div
      ref={containerRef}
      onClick={handleBackdropClick}
      className={cn(
        'fixed inset-0 z-[1000] flex items-center justify-center',
        'bg-black/85 backdrop-blur-sm',
      )}
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'image preview'}
    >
      <img
        src={src}
        alt={alt || 'preview'}
        className="max-h-[90vh] max-w-[90vw] object-contain rounded-claude-md shadow-2xl"
        draggable={false}
      />

      {/* 关闭按钮右上 */}
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭"
        className={cn(
          'absolute top-4 right-4 w-9 h-9 rounded-full',
          'flex items-center justify-center',
          'bg-white/10 hover:bg-white/20 text-white',
          'border border-white/20 transition-colors',
        )}
      >
        <X className="w-4 h-4" />
      </button>

      {/* alt 文字左下 */}
      {alt && (
        <div className="absolute bottom-4 left-4 max-w-[60vw] text-xs text-white/85 bg-black/40 rounded-claude-sm px-2 py-1 truncate">
          {alt}
        </div>
      )}
    </div>
  )

  // SSR / 测试环境 document 不一定有, 加保护
  if (typeof document === 'undefined') return null
  return createPortal(node, document.body)
}
