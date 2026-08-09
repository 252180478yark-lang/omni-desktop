import { useState, useRef, useEffect, useMemo } from 'react'
import { Send, Paperclip, X, Square, Loader2, Pause, Check, Mic, Sparkles, Wrench } from 'lucide-react'
import type { ChatAttachment } from '@shared/types'
import type { AgentStatus, ActiveToolHint } from '@/hooks/useAgentChat'
import { SKILL_REGISTRY } from '@/lib/skill-registry'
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
  /** 流内技能菜单卡: 工具条 Sparkles 按钮 (Ctrl+J 同款入口, 在消息流里插全菜单卡) */
  onOpenSkillMenu?: () => void
  /** "/" 行内菜单确认: ChatLayout 注入单候选技能卡 (直进 form 态) */
  onPickSlash?: (skillId: string) => void
  /** 技能建议卡「填入输入框」: nonce 变化时把 text 填进输入框 (同文案重复注入也触发) */
  draftInject?: { text: string; nonce: number } | null
}

interface UploadedFile {
  url: string
  filename: string
  mime: string
}

/**
 * 全量多模态: 上传文件 → ChatAttachment.type 映射.
 * image/video 单独成型; 表格类 (csv/xlsx/tsv) 归 'table' (UI 文件名 chip + main
 * 注入路径让 claude Read 成文本); 其余 (pdf/md/txt/json/audio…) 归 'link'.
 */
function attachmentTypeForMime(mime: string, filename: string): ChatAttachment['type'] {
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  const ext = (filename.split('.').pop() || '').toLowerCase()
  if (['csv', 'xlsx', 'xls', 'tsv'].includes(ext)) return 'table'
  if (mime === 'text/csv' || mime.includes('spreadsheet')) return 'table'
  return 'link'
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
export function InputBar({ sessionId, running, status, activeTool, onSend, onCancel, onOpenSkillMenu, onPickSlash, draftInject }: Props) {
  const [input, setInput] = useState('')
  const [files, setFiles] = useState<UploadedFile[]>([])
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  // "/" 行内菜单: 输入以 '/' 开头且第一段未敲空格时浮出; Esc 关到下次输入变化
  const [slashIdx, setSlashIdx] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const slashListRef = useRef<HTMLDivElement | null>(null)
  // 语音输入: 录音(MediaRecorder) → KE 本地 faster-whisper 转写 → append 到输入框
  const [recording, setRecording] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])

  // 切片 6: isBusy 由 status 推 (running 跟 status 应该同步, 用 status 更精细)
  const isBusy = status === 'thinking' || status === 'tool_running' || status === 'waiting_gate' || running

  // "/" 行内菜单候选: '/' 后第一段 (无空格) 当前缀, 子串过滤 id/name/desc
  const slashItems = useMemo(() => {
    if (!onPickSlash || slashDismissed) return []
    const m = /^\/(\S*)$/.exec(input)
    if (!m) return []
    const q = (m[1] || '').toLowerCase()
    if (!q) return SKILL_REGISTRY
    return SKILL_REGISTRY.filter((s) =>
      `${s.id} ${s.name} ${s.desc}`.toLowerCase().includes(q))
  }, [input, slashDismissed, onPickSlash])
  const slashOpen = slashItems.length > 0

  // 输入变化 → 解除 Esc 关闭 + 选中项归零 (过滤结果变了防越界)
  useEffect(() => {
    setSlashDismissed(false)
    setSlashIdx(0)
  }, [input])

  // 选中项滚进可视区 (仿 CommandPalette)
  useEffect(() => {
    if (!slashListRef.current) return
    const el = slashListRef.current.querySelector<HTMLElement>(`[data-slash-idx="${slashIdx}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [slashIdx])

  /** "/" 菜单确认: 通知 ChatLayout 注入单候选技能卡 + 清空输入框 */
  const confirmSlash = (skillId: string) => {
    onPickSlash?.(skillId)
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  // 技能面板「填入输入框」: nonce 变化 → text 填进输入框并聚焦 (老板可微调再发)
  useEffect(() => {
    if (!draftInject) return
    setInput(draftInject.text)
    setTimeout(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 160) + 'px'
    }, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftInject?.nonce])

  const handleSend = () => {
    if (isBusy) return
    if (!input.trim() && files.length === 0) return
    // 注意: 附件路径不在这里拼进 prompt 文本了 — main 端 (ipc-handler.buildPromptWithAttachments)
    // 统一把宿主绝对路径注入, 让 claude 用 Read 工具读. 这里只把附件 meta 透传给 main.
    const prompt = input.trim()
    const attachments: ChatAttachment[] = files.map((f) => ({
      type: attachmentTypeForMime(f.mime, f.filename),
      url: f.url,
      label: f.filename,
    }))
    onSend(prompt, attachments)
    setInput('')
    setFiles([])
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  /** 真正上传一组 File → 落宿主 → 入 files state. 选择/拖拽/粘贴三入口共用. */
  const uploadFiles = async (list: File[]) => {
    if (list.length === 0) return
    if (!sessionId) return  // welcome 屏没 session, 守一层
    setUploading(true)
    try {
      for (const f of list) {
        const buf = await f.arrayBuffer()
        const r = await window.api.uploadFile({
          session_id: sessionId,
          file: { name: f.name, type: f.type, data: buf },
        })
        setFiles((prev) => [...prev, { url: r.url, filename: r.filename, mime: r.mime }])
      }
    } finally {
      setUploading(false)
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files
    if (!list || list.length === 0) return
    await uploadFiles(Array.from(list))
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  // 拖拽上传: 拖文件进输入框区域松手即上传 (拆竞品图/详情页高频)
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    if (!sessionId) return
    const dropped = Array.from(e.dataTransfer?.files || [])
    if (dropped.length > 0) await uploadFiles(dropped)
  }

  // 粘贴上传: Ctrl+V 截图 (老板拆详情页/竞品图刚需) — 从 clipboard items 抽文件
  const handlePaste = async (e: React.ClipboardEvent) => {
    if (!sessionId) return
    const items = Array.from(e.clipboardData?.items || [])
    const pasted: File[] = []
    for (const it of items) {
      if (it.kind === 'file') {
        const f = it.getAsFile()
        if (f) pasted.push(f)
      }
    }
    if (pasted.length > 0) {
      e.preventDefault()  // 有文件才拦截默认 (纯文本粘贴照常)
      await uploadFiles(pasted)
    }
  }

  const handleTextareaInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 160) + 'px'
  }

  // 语音输入: 点麦克风开始录, 再点停止 → 本地转写 → append 到输入框
  const startRecording = async () => {
    if (recording || transcribing) return
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const useWebm = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
      const rec = new MediaRecorder(stream, useWebm ? { mimeType: 'audio/webm' } : undefined)
      audioChunksRef.current = []
      rec.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data) }
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(audioChunksRef.current, { type: rec.mimeType || 'audio/webm' })
        if (blob.size === 0) return
        setTranscribing(true)
        try {
          const buf = await blob.arrayBuffer()
          const r = await window.api.transcribeAudio({ audio: buf, mime: blob.type })
          if (r.ok && r.text) {
            setInput((prev) => (prev.trim() ? prev.trim() + ' ' : '') + r.text)
          } else {
            alert(`语音转写失败：${r.error || '未知'}（KE 没起 / 模型没装好？先手打）`)
          }
        } finally {
          setTranscribing(false)
        }
      }
      rec.start()
      mediaRecorderRef.current = rec
      setRecording(true)
    } catch (e) {
      alert('麦克风打不开：' + (e as Error).message + '（检查系统/应用麦克风权限）')
    }
  }
  const stopRecording = () => {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop()
      setRecording(false)
    }
  }
  const toggleRecording = () => { void (recording ? stopRecording() : startRecording()) }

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

        <div
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); if (sessionId) setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onPaste={handlePaste}
          className={cn(
            'relative flex items-end gap-2 px-3 py-2 rounded-claude-lg',
            'bg-claude-card dark:bg-claude-cardDark',
            'border transition-colors',
            'shadow-lg shadow-claude-border/30 dark:shadow-black/30',
            dragOver
              ? 'border-claude-accent dark:border-claude-accentDark border-dashed bg-claude-accentBg/40 dark:bg-claude-accentBgDark/40'
              : 'border-claude-border dark:border-claude-borderDark focus-within:border-claude-accent dark:focus-within:border-claude-accentDark',
          )}>
          {/* "/" 行内技能菜单 (输入框上方浮出; ↑↓ 选 Enter/Tab 确认 Esc 关) */}
          {slashOpen && (
            <div className={cn(
              'absolute bottom-full left-0 right-0 mb-2 z-20',
              'rounded-claude-md overflow-hidden',
              'bg-claude-card dark:bg-claude-cardDark',
              'border border-claude-border dark:border-claude-borderDark',
              'shadow-xl shadow-black/20',
            )}>
              <div ref={slashListRef} className="max-h-64 overflow-y-auto py-1">
                {slashItems.map((s, idx) => {
                  const isActive = idx === slashIdx
                  return (
                    <button
                      key={s.id}
                      data-slash-idx={idx}
                      onMouseEnter={() => setSlashIdx(idx)}
                      onMouseDown={(e) => e.preventDefault()}  // 防 textarea 失焦
                      onClick={() => confirmSlash(s.id)}
                      className={cn(
                        'w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors',
                        isActive
                          ? 'bg-claude-accentBg dark:bg-claude-accentBgDark'
                          : 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                      )}
                    >
                      {s.kind === 'skill'
                        ? <Sparkles className="w-3 h-3 shrink-0 text-claude-textSoft dark:text-claude-textSoftDark" />
                        : <Wrench className="w-3 h-3 shrink-0 text-claude-textSoft dark:text-claude-textSoftDark" />}
                      <span className={cn(
                        'shrink-0 font-mono text-[11px]',
                        isActive
                          ? 'text-claude-accent dark:text-claude-accentDark'
                          : 'text-claude-textSoft dark:text-claude-textSoftDark',
                      )}>
                        /{s.id}
                      </span>
                      <span className="shrink-0 text-xs font-medium text-claude-text dark:text-claude-textDark">
                        {s.name}
                      </span>
                      <span className="flex-1 min-w-0 text-[11px] truncate text-claude-textSoft dark:text-claude-textSoftDark">
                        {s.desc.slice(0, 40)}
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className={cn(
                'flex items-center gap-3 px-3 h-7 text-[10px]',
                'border-t border-claude-border dark:border-claude-borderDark',
                'text-claude-textWeak dark:text-claude-textWeakDark',
                'bg-claude-bgSoft/60 dark:bg-claude-bgSoftDark/60',
              )}>
                <span>↑↓ 选</span>
                <span>Enter/Tab 确认</span>
                <span>Esc 关</span>
                <span className="ml-auto">{slashItems.length} 个技能</span>
              </div>
            </div>
          )}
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
            accept="image/*,video/*,audio/*,.pdf,.md,.txt,.json,.csv,.xlsx,.xls,.tsv"
            onChange={handleFileUpload}
            className="hidden"
          />
          {onOpenSkillMenu && (
            <button
              onClick={onOpenSkillMenu}
              className={cn(
                'shrink-0 w-9 h-9 rounded-claude-sm flex items-center justify-center transition-colors',
                'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
              )}
              title="技能菜单 (Ctrl+J)，或输入 / 快速选"
            >
              <Sparkles className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={toggleRecording}
            disabled={transcribing || isBusy}
            className={cn(
              'shrink-0 w-9 h-9 rounded-claude-sm flex items-center justify-center transition-colors',
              recording
                ? 'bg-claude-error text-white animate-claude-pulse'
                : transcribing
                  ? 'text-claude-textWeak cursor-wait'
                  : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
            )}
            title={recording ? '录音中·点停止并转文字' : transcribing ? '本地转写中…' : '语音输入（本地转文字）'}
          >
            {transcribing
              ? <Loader2 className="w-4 h-4 animate-spinner-rotate" />
              : recording
                ? <Square className="w-3.5 h-3.5" />
                : <Mic className="w-4 h-4" />}
          </button>
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onInput={handleTextareaInput}
            onKeyDown={(e) => {
              // IME 组词中 (中文输入法) 不抢 Enter/方向键
              if (e.nativeEvent.isComposing) return
              if (slashOpen) {
                // 菜单开着时 Enter/Tab/↑↓/Esc 被菜单消费, 与发送互斥
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setSlashIdx((i) => Math.min(slashItems.length - 1, i + 1))
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSlashIdx((i) => Math.max(0, i - 1))
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  const item = slashItems[slashIdx]
                  if (item) confirmSlash(item.id)
                  return
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setSlashDismissed(true)
                  return
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            placeholder={isBusy ? '可以先输入下一条…（等当前跑完再发）' : '问点啥…（Enter 发送，Shift+Enter 换行，/ 选技能）'}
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
