import { useState } from 'react'
import { Brain, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/cn'

interface Props {
  text: string
  durationMs?: number
}

/**
 * Claude 的 thinking content (extended thinking 模式才有).
 * 默认折叠, 显示 "Claude 思考了 X 秒 · 点开看推理过程".
 * 展开后淡灰斜体显示原文 (简单的换行渲染, 不走完整 markdown 避免内嵌干扰).
 */
export function ThinkingBlock({ text, durationMs }: Props) {
  const [open, setOpen] = useState(false)
  const charCount = text.length
  const hint = durationMs
    ? `Claude 思考了 ${(durationMs / 1000).toFixed(1)} 秒`
    : `Claude 思考过程 (${charCount} 字)`

  return (
    <div
      className={cn(
        'self-start max-w-2xl ml-11',
        'rounded-claude-md border border-dashed',
        'border-claude-borderSoft dark:border-claude-borderSoftDark',
        'bg-claude-bgSoft/40 dark:bg-claude-bgSoftDark/40',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'w-full flex items-center gap-2 px-3 py-2 text-xs',
          'text-claude-textSoft dark:text-claude-textSoftDark',
          'hover:text-claude-text dark:hover:text-claude-textDark transition-colors',
        )}
      >
        <Brain className="w-3.5 h-3.5 shrink-0 text-claude-accent dark:text-claude-accentDark" />
        <span className="flex-1 text-left">{hint}</span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        )}
      </button>
      {open && (
        <div
          className={cn(
            'px-4 pb-3 pt-1 text-xs italic whitespace-pre-wrap leading-relaxed',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'border-t border-claude-borderSoft dark:border-claude-borderSoftDark',
          )}
        >
          {text}
        </div>
      )}
    </div>
  )
}
