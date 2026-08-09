import { useState } from 'react'
import { ImageOff, Download } from 'lucide-react'
import { cn } from '@/lib/cn'
import { Lightbox } from './Lightbox'
import { downloadAttachment } from './download'

interface Props {
  url: string
  thumbnail_url?: string
  alt?: string
}

/**
 * 切片 4: 图片附件 inline 缩略图.
 *
 * - max-w-md / max-h-72 / rounded-claude-md / border claude-border
 * - 点击打开 Lightbox 全屏预览
 * - 支持 file://, http://, https:// 协议 (Electron 已通 webSecurity 配置允许 file://)
 * - 加载失败显示 broken icon + alt 文字 (claude-error 色)
 * - 优先 thumbnail_url 显示缩略, 全屏用原图 url
 */
export function ImageAttachment({ url, thumbnail_url, alt }: Props) {
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState(false)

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
        <ImageOff className="w-4 h-4 shrink-0" />
        <span className="truncate">
          {alt ? `加载失败: ${alt}` : '图片加载失败'}
        </span>
      </div>
    )
  }

  const src = thumbnail_url || url

  return (
    <>
      <div className="relative inline-block group">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(
            'block overflow-hidden p-0',
            'rounded-claude-md',
            'border border-claude-border dark:border-claude-borderDark',
            'bg-claude-card dark:bg-claude-cardDark',
            'hover:border-claude-accentSoft dark:hover:border-claude-accentSoftDark',
            'transition-colors',
          )}
          aria-label={alt ? `预览图片: ${alt}` : '预览图片'}
        >
          <img
            src={src}
            alt={alt || 'image'}
            className="max-w-md max-h-72 w-auto h-auto object-contain block"
            loading="lazy"
            onError={() => setBroken(true)}
            draggable={false}
          />
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); downloadAttachment(url, alt) }}
          aria-label="下载图片"
          title="下载"
          className={cn(
            'absolute top-2 right-2 w-7 h-7 rounded-full',
            'flex items-center justify-center',
            'bg-black/45 hover:bg-black/65 text-white',
            'opacity-0 group-hover:opacity-100 transition-opacity',
          )}
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>

      {open && <Lightbox src={url} alt={alt} onClose={() => setOpen(false)} />}
    </>
  )
}
