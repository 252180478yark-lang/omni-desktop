import { useRef, useState } from 'react'
import { Maximize2, VideoOff, Download } from 'lucide-react'
import { cn } from '@/lib/cn'
import { downloadAttachment } from './download'

interface Props {
  url: string
  thumbnail_url?: string
  /** @deprecated 兼容旧 ToolResultCard 的 poster 参数 (切片 4 之前的 API). 新代码用 thumbnail_url. */
  poster?: string
  label?: string
}

/**
 * 切片 4: HTML5 video inline 内嵌 player.
 *
 * - 直接 <video controls> 不用第三方库
 * - max-w-md / aspect-video / rounded-claude-md / border claude-border
 * - preload="metadata" 节流, 不预加载全部数据
 * - poster 用 thumbnail_url
 * - 左上角 expand icon → 调用 HTML5 fullscreen API 全屏播放
 * - label 显示在视频上方 (若有)
 * - 加载失败显示 broken icon
 */
export function VideoAttachment({ url, thumbnail_url, poster, label }: Props) {
  const posterSrc = thumbnail_url || poster
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [broken, setBroken] = useState(false)

  const requestFullscreen = () => {
    const el = videoRef.current
    if (!el) return
    // HTML5 / webkit / ms 兼容
    const req =
      el.requestFullscreen ||
      (el as unknown as { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen ||
      (el as unknown as { msRequestFullscreen?: () => Promise<void> }).msRequestFullscreen
    if (req) {
      try { req.call(el) } catch (e) { console.warn('[VideoAttachment] fullscreen failed', e) }
    }
  }

  if (broken) {
    return (
      <div
        className={cn(
          'inline-flex items-center gap-2 px-3 py-2',
          'rounded-claude-md max-w-md',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'border border-claude-border dark:border-claude-borderDark',
          'text-xs text-claude-error',
        )}
        title={url}
      >
        <VideoOff className="w-4 h-4 shrink-0" />
        <span className="truncate">{label ? `视频加载失败: ${label}` : '视频加载失败'}</span>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'relative max-w-md w-full',
        'rounded-claude-md overflow-hidden',
        'border border-claude-border dark:border-claude-borderDark',
        'bg-claude-card dark:bg-claude-cardDark',
      )}
    >
      {label && (
        <div className="px-3 py-1.5 text-xs text-claude-textSoft dark:text-claude-textSoftDark border-b border-claude-borderSoft dark:border-claude-borderSoftDark truncate">
          {label}
        </div>
      )}
      <video
        ref={videoRef}
        src={url}
        poster={posterSrc}
        controls
        preload="metadata"
        onError={() => setBroken(true)}
        className="w-full aspect-video bg-black object-contain block"
      />
      <button
        type="button"
        onClick={requestFullscreen}
        aria-label="全屏播放"
        className={cn(
          'absolute top-2 left-2 w-7 h-7 rounded-full',
          'flex items-center justify-center',
          'bg-black/45 hover:bg-black/65 text-white',
          'transition-colors',
        )}
        style={{ top: label ? '2.5rem' : '0.5rem' }}
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => downloadAttachment(url, label)}
        aria-label="下载视频"
        title="下载"
        className={cn(
          'absolute right-2 w-7 h-7 rounded-full',
          'flex items-center justify-center',
          'bg-black/45 hover:bg-black/65 text-white',
          'transition-colors',
        )}
        style={{ top: label ? '2.5rem' : '0.5rem' }}
      >
        <Download className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
