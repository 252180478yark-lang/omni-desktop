import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FileText } from 'lucide-react'
import { cn } from '@/lib/cn'

interface Props {
  markdown: string
  label?: string
}

/**
 * 切片 4: Markdown 附件富文本渲染.
 *
 * - react-markdown + remark-gfm (表格/列表/代码块/链接)
 * - Tailwind prose 主题: text-sm, claude 锈橙红 accent (link/code/heading 颜色对齐 MessageBubble)
 * - 代码块: 无 syntax highlight 库, 仅 monospace + 灰底 (跟 prose-code 配置一致)
 * - label 显示在顶部一条灰栏 (若有)
 *
 * 注: highlight.js / prism 没装, 代码块走 prose-code 默认 mono 样式 (CLAUDE.md 兼容).
 */
export function MarkdownAttachment({ markdown, label }: Props) {
  return (
    <div
      className={cn(
        'w-full max-w-2xl',
        'rounded-claude-md overflow-hidden',
        'border border-claude-border dark:border-claude-borderDark',
        'bg-claude-card dark:bg-claude-cardDark',
      )}
    >
      {label && (
        <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bgSoft dark:bg-claude-bgSoftDark text-xs text-claude-textSoft dark:text-claude-textSoftDark">
          <FileText className="w-3.5 h-3.5" />
          <span className="truncate">{label}</span>
        </div>
      )}
      <div
        className={cn(
          'px-4 py-3 prose prose-sm dark:prose-invert max-w-none',
          'text-claude-text dark:text-claude-textDark',
          // claude tokens 注入 prose
          'prose-headings:text-claude-text dark:prose-headings:text-claude-textDark',
          'prose-strong:text-claude-text dark:prose-strong:text-claude-textDark',
          'prose-a:text-claude-accent dark:prose-a:text-claude-accentDark',
          'prose-code:text-claude-accent dark:prose-code:text-claude-accentDark',
          'prose-code:bg-claude-bgSoft dark:prose-code:bg-claude-bgSoftDark',
          'prose-code:px-1 prose-code:rounded prose-code:before:content-none prose-code:after:content-none',
          'prose-pre:bg-claude-bgSoft dark:prose-pre:bg-claude-bgSoftDark prose-pre:text-claude-text dark:prose-pre:text-claude-textDark prose-pre:border prose-pre:border-claude-borderSoft dark:prose-pre:border-claude-borderSoftDark',
          'prose-blockquote:border-l-claude-accent dark:prose-blockquote:border-l-claude-accentDark',
          'prose-hr:border-claude-borderSoft dark:prose-hr:border-claude-borderSoftDark',
          'prose-table:text-xs',
          'prose-th:text-claude-textSoft dark:prose-th:text-claude-textSoftDark',
          'prose-td:border-claude-borderSoft dark:prose-td:border-claude-borderSoftDark',
        )}
      >
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
      </div>
    </div>
  )
}
