import { useState, useRef } from 'react'
import { Send, Paperclip, X, Square, Loader2, Pause, Check } from 'lucide-react'
import type { ChatAttachment } from '@shared/types'
import type { AgentStatus, ActiveToolHint } from '@/hooks/useAgentChat'
import { cn } from '@/lib/cn'

interface Props {
  // 可能 null: 在 WelcomeScreen 屏 (无 session) 也渲染 InputBar; 文件上传需要
  // sessionId, 所以 sessionId null 时禁用附件按钮 (老板先发一句话再上传).
  sessionId: string | null
  running: boolean
  /** 切片 6: 4 状态机 (idle/thinking/tool_running/waiting_gate/done)
   *  推出 hint 行 + 控制 Send/Cancel 按钮渲染 */
  status: AgentStatus
  /** 切片 6: tool_running 时显示在 hint 文字里 */
  activeTool: ActiveToolHint | null
  onSend: (prompt: string, attachments?: ChatAttachment[]) => void
  onCancel: () => void
}

interface UploadedFile {
  url: string
  filename: string
  mime: string
}

/**
 * 切片 6: InputBar + 4 状态独立 UI
 *
 * 状态条 (StatusHint) 上方一条细 hint:
 * - idle: 不显示 hint
 * - thinking: 3 点 pulse + "Claude 思考中…" 灰色
 * - tool_running: spinner + "正在调 {tool_name}…" 锈橙
 * - waiting_gate: Pause icon + "等老板审批（右边看 human_gate 卡片）" 警告色
 * - done: ✓ + "已完成" 绿色 (1s 后由 useAgentChat 自动回 idle)
 *
 * 输入框 + Send 按钮:
 * - 输入框任何状态都能输入 (老板可以预先打字)
 * - isBusy (thinking/tool_running/waiting_gate) → Send 变 Square 红色 cancel
 * - idle/done → Send 锈橙 enabled (有内容时)
 */
export function InputBar({ sessionId, running, status, activeTool, onSend, onCancel }: Props) {
  const [input, setInput] = useState('')
  const [files, setFiles] = useState<UploadedFile[]>([])
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // 切片 6: isBusy 由 status 推 (running 跟 status 应该同步, 用 status 更精细)
  const isBusy = status === 'thinking' || status === 'tool_running' || status === 'waiting_gate' || running

  const handleSend = () => {
    if (isBusy) return
    if (!input.trim() && files.length === 0) return
    let prompt = input.trim()
    if (files.length > 0) {
      const fileList = files.map((f) => `- ${f.filename}: ${f.url}`).join('\n')
      prompt = `${prompt}\n\n附件：\n${fileList}`
    }
    const attachments: ChatAttachment[] = files.map((f) => ({
      type: f.mime.startsWith('image/') ? 'image' : f.mime.startsWith('video/') ? 'video' : 'link',
      url: f.url,
      label: f.filename,
    }))
    onSend(prompt, attachments)
    setInput('')
    setFiles([])
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files
    if (!list || list.length === 0) return
    if (!sessionId) return  // welcome 屏没 session, 上传按钮已禁; 守一层
    setUploading(true)
    try {
      for (const f of Array.from(list)) {
        const buf = await f.arrayBuffer()
        const r = await window.api.uploadFile({
          session_id: sessionId,
          file: { name: f.name, type: f.type, data: buf },
        })
        setFiles((prev) => [...prev, { url: r.url, filename: r.filename, mime: r.mime }])
      }
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleTextareaInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }

  const canSendPress = !isBusy && (input.trim().length > 0 || files.length > 0)

  return (
    <div className="absolute bottom-0 left-0 right-0 px-6 pb-6 pointer-events-none">
      <div className="max-w-3xl mx-auto pointer-events-auto">
        {/* 切片 6: 状态 hint 行 (idle 时返 null) */}
        <StatusHint status={status} activeTool={activeTool} />

        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {files.map((f, idx) => (
              <span
                key={idx}
                className={cn(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-claude-sm text-xs',
                  'bg-claude-accentBg dark:bg-claude-accentBgDark',
                  'border border-claude-accentSoft/40 dark:border-claude-accentSoftDark/40',
                  'text-claude-text dark:text-claude-textDark',
                )}
              >
                <Paperclip className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
                {f.filename}
                <button onClick={() => setFiles(files.filter((_, i) => i !== idx))}>
                  <X className="w-3 h-3 text-claude-textWeak hover:text-claude-error" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className={cn(
          'flex items-end gap-2 px-3 py-2 rounded-claude-lg',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-lg shadow-claude-border/30 dark:shadow-black/30',
          'focus-within:border-claude-accent dark:focus-within:border-claude-accentDark transition-colors',
        )}>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || !sessionId}
            className={cn(
              'shrink-0 w-9 h-9 rounded-claude-sm flex items-center justify-center transition-colors',
              sessionId
                ? 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark'
                : 'text-claude-textWeak cursor-not-allowed',
            )}
            title={sessionId ? '附件' : '先发送一句话以创建对话'}
          >
            <Paperclip className="w-4 h-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,.pdf,.md,.txt,.json"
            onChange={handleFileUpload}
            className="hidden"
          />
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onInput={handleTextareaInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            placeholder={isBusy ? '可以先输入下一条…（等当前跑完再发）' : '问点啥…（Enter 发送，Shift+Enter 换行）'}
            rows={1}
            className={cn(
              'flex-1 resize-none bg-transparent border-0 focus:outline-none text-sm py-1',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
              'min-h-[24px] max-h-40',
            )}
          />
          {isBusy ? (
            <button
              onClick={onCancel}
              className={cn(
                'shrink-0 w-9 h-9 rounded-claude-sm flex items-center justify-center transition-colors',
                'bg-claude-error hover:opacity-90 text-white',
              )}
              title="停止"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!canSendPress}
              className={cn(
                'shrink-0 w-9 h-9 rounded-claude-sm flex items-center justify-center transition-all',
                canSendPress
                  ? 'bg-claude-accent dark:bg-claude-accentDark text-white shadow-md hover:opacity-90'
                  : 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textWeak cursor-not-allowed',
              )}
              title="发送"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * 切片 6: 状态 hint 行 (输入框上方一条细 hint)
 *
 * - idle:        不渲染
 * - thinking:    3 点 pulse + "Claude 思考中…" 灰
 * - tool_running: spinner + "正在调 {tool_name}…" 锈橙
 * - waiting_gate: Pause icon + "等老板审批" 警告色
 * - done:        ✓ + "已完成" 绿
 */
function StatusHint({ status, activeTool }: { status: AgentStatus; activeTool: ActiveToolHint | null }) {
  if (status === 'idle') return null

  if (status === 'thinking') {
    return (
      <div className={cn(
        'flex items-center gap-2 mb-2 px-2 text-xs italic',
        'text-claude-textSoft dark:text-claude-textSoftDark',
      )}>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse" />
          <span
            className="w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse"
            style={{ animationDelay: '0.2s' }}
          />
          <span
            className="w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse"
            style={{ animationDelay: '0.4s' }}
          />
        </span>
        <span>Claude 思考中…</span>
      </div>
    )
  }

  if (status === 'tool_running') {
    return (
      <div className={cn(
        'flex items-center gap-2 mb-2 px-2 text-xs',
        'text-claude-accent dark:text-claude-accentDark',
      )}>
        <Loader2 className="w-3 h-3 animate-spinner-rotate" />
        <span>
          正在调 <span className="font-medium">{activeTool?.tool_name || 'tool'}</span>…
        </span>
      </div>
    )
  }

  if (status === 'waiting_gate') {
    return (
      <div className={cn(
        'flex items-center gap-2 mb-2 px-2 text-xs',
        'text-claude-warning',
      )}>
        <Pause className="w-3 h-3" />
        <span>等老板审批（右侧看 human_gate 卡片）</span>
      </div>
    )
  }

  if (status === 'done') {
    return (
      <div className={cn(
        'flex items-center gap-2 mb-2 px-2 text-xs',
        'text-claude-success',
      )}>
        <Check className="w-3 h-3" />
        <span>已完成</span>
      </div>
    )
  }

  return null
}
