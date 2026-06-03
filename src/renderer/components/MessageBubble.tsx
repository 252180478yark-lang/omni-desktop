import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { User2 } from 'lucide-react'
import { Logo } from './Logo'
import { cn } from '@/lib/cn'
import type { ChatAttachment } from '@shared/types'
import { ImageAttachment } from './attachments/ImageAttachment'
import { VideoAttachment } from './attachments/VideoAttachment'
import { JsonAttachment } from './attachments/JsonAttachment'
import { MarkdownAttachment } from './attachments/MarkdownAttachment'
import { MessageFeedback } from './MessageFeedback'
import { BugReportButton } from './BugReportButton'

interface Props {
  role: 'user' | 'assistant'
  text: string
  streaming?: boolean
  attachments?: ChatAttachment[]
  // === 反馈飞轮 (2026-05-28 phase A) ===
  // 给 assistant 消息渲染 👍 👎 按钮; user 消息不需要 (老板自己说的不评分)
  // streaming 时也不显 (还在流, 评分太早). messageId/sessionId 缺一不显.
  messageId?: string
  sessionId?: string
  toolUseIds?: string[]
}

/**
 * 切片 4: 在 user/assistant 气泡里 first-class 渲染多模态附件
 *   - 6 种 type → 派发到 4 个组件 (image / video / json / markdown);
 *     table 复用 JsonAttachment, link 单独 <a>
 *   - 用户气泡里附件挂气泡下方右对齐;
 *     assistant 气泡里附件挂正文下方左对齐, 跟 prose 同栏
 */
function renderAttachments(attachments: ChatAttachment[] | undefined) {
  if (!attachments || attachments.length === 0) return null
  return (
    <div className="flex flex-col gap-2 mt-2 not-prose">
      {attachments.map((att, i) => {
        if (att.type === 'image' && att.url) {
          return (
            <ImageAttachment
              key={i}
              url={att.url}
              alt={att.alt}
              thumbnail_url={att.thumbnail_url}
            />
          )
        }
        if (att.type === 'video' && att.url) {
          return (
            <VideoAttachment
              key={i}
              url={att.url}
              thumbnail_url={att.thumbnail_url}
              label={att.label}
            />
          )
        }
        if (att.type === 'json' && att.data !== undefined) {
          return <JsonAttachment key={i} data={att.data} label={att.label} />
        }
        if (att.type === 'markdown' && att.markdown) {
          return <MarkdownAttachment key={i} markdown={att.markdown} label={att.label} />
        }
        if (att.type === 'table' && att.data !== undefined) {
          // table 类型复用 JsonAttachment (内置 object-array → 表格 渲染)
          return <JsonAttachment key={i} data={att.data} label={att.label} />
        }
        if (att.type === 'link' && (att.href || att.url)) {
          return (
            <a
              key={i}
              href={att.href || att.url}
              target="_blank"
              rel="noreferrer"
              className="text-claude-accent dark:text-claude-accentDark underline text-sm break-all"
            >
              {att.label || att.href || att.url}
            </a>
          )
        }
        return null
      })}
    </div>
  )
}

export function MessageBubble({ role, text, streaming, attachments, messageId, sessionId, toolUseIds }: Props) {
  // hover 才出反馈按钮; popover 打开时父级 hover 状态可能因 popover 浮出消失,
  // MessageFeedback 内部 popoverOpen 时强制 visible (不会真被隐藏)
  const [hover, setHover] = useState(false)
  // 反馈按钮显示条件: assistant 角色 + 非流式 + 有 id + 有文本
  const canRateThisMessage =
    role === 'assistant' && !streaming && !!messageId && !!sessionId && !!text
  // Bug 报告按钮: 所有消息 (user/assistant) 都给, 非流式 + 有 sessionId 才显
  // (spec: "所有消息(不只 assistant)右下角加 🐛")
  const canBugReport = !streaming && !!sessionId && !!text

  if (role === 'user') {
    return (
      <div
        className="flex gap-3 max-w-3xl self-end flex-row-reverse"
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        <div
          className={cn(
            'w-8 h-8 rounded-full shrink-0 flex items-center justify-center',
            'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'border border-claude-border dark:border-claude-borderDark',
          )}
        >
          <User2 className="w-4 h-4" />
        </div>
        <div className="flex flex-col items-end gap-2 min-w-0">
          {text && (
            <div className={cn(
              'rounded-claude-lg px-4 py-2.5 text-sm leading-relaxed',
              'bg-claude-accentBg dark:bg-claude-accentBgDark',
              'border border-claude-accentSoft/30 dark:border-claude-accentSoftDark/30',
              'text-claude-text dark:text-claude-textDark',
              'whitespace-pre-wrap',
            )}>
              {text}
            </div>
          )}
          {renderAttachments(attachments)}
          {/* Bug 报告 (user 消息只 🐛 不需要 👍👎) */}
          {canBugReport && sessionId && (
            <div className="not-prose flex justify-end">
              <BugReportButton
                sessionId={sessionId}
                messageId={messageId}
                visible={hover}
                contextLabel="用户消息"
              />
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex gap-3 max-w-3xl self-start"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div className="w-8 h-8 shrink-0 flex items-center justify-center">
        <Logo size={26} />
      </div>
      <div className={cn(
        'prose prose-sm dark:prose-invert max-w-none leading-relaxed flex-1 min-w-0',
        'text-claude-text dark:text-claude-textDark',
        // 调整 prose 默认色, 让链接/代码块跟 claude 锈橙红主题协调
        'prose-headings:text-claude-text dark:prose-headings:text-claude-textDark',
        'prose-strong:text-claude-text dark:prose-strong:text-claude-textDark',
        'prose-a:text-claude-accent dark:prose-a:text-claude-accentDark',
        'prose-code:text-claude-accent dark:prose-code:text-claude-accentDark',
        'prose-code:bg-claude-bgSoft dark:prose-code:bg-claude-bgSoftDark prose-code:px-1 prose-code:rounded prose-code:before:content-none prose-code:after:content-none',
      )}>
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
        {streaming && (
          <span className="inline-block w-2 h-4 ml-0.5 bg-claude-accent dark:bg-claude-accentDark animate-cursor-blink align-middle" />
        )}
        {renderAttachments(attachments)}
        {/* 反馈飞轮 (2026-05-28 phase A): hover 出 👍 👎 + 🐛 报 bug */}
        {(canRateThisMessage || canBugReport) && sessionId && (
          <div className="not-prose mt-1.5 flex justify-end items-center gap-2">
            {canRateThisMessage && messageId && (
              <MessageFeedback
                sessionId={sessionId}
                messageId={messageId}
                text={text}
                toolUseIds={toolUseIds}
                visible={hover}
              />
            )}
            {canBugReport && (
              <BugReportButton
                sessionId={sessionId}
                messageId={messageId}
                visible={hover}
                contextLabel="助手消息"
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
