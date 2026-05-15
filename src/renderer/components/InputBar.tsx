import { useState, useRef } from 'react'
import { Send, Paperclip, X, Square } from 'lucide-react'
import type { ChatAttachment } from '@shared/types'
import { cn } from '@/lib/cn'

interface Props {
  sessionId: string
  running: boolean
  onSend: (prompt: string, attachments?: ChatAttachment[]) => void
  onCancel: () => void
}

interface UploadedFile {
  url: string
  filename: string
  mime: string
}

export function InputBar({ sessionId, running, onSend, onCancel }: Props) {
  const [input, setInput] = useState('')
  const [files, setFiles] = useState<UploadedFile[]>([])
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const handleSend = () => {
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

  return (
    <div className="absolute bottom-0 left-0 right-0 px-6 pb-6 pointer-events-none">
      <div className="max-w-3xl mx-auto pointer-events-auto">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {files.map((f, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-xs text-gemini"
              >
                <Paperclip className="w-3 h-3 text-indigo-500" />
                {f.filename}
                <button onClick={() => setFiles(files.filter((_, i) => i !== idx))}>
                  <X className="w-3 h-3 text-gemini-weak hover:text-red-500" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className={cn(
          'flex items-end gap-2 px-3 py-2 rounded-2xl bg-gemini-card border border-gemini',
          'shadow-lg shadow-slate-200/30 dark:shadow-black/30',
          'focus-within:border-indigo-300 dark:focus-within:border-indigo-700 transition-colors',
        )}>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-gemini-soft hover:bg-gemini-soft transition-colors"
            title="附件"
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
            placeholder="问点啥…（Enter 发送，Shift+Enter 换行）"
            rows={1}
            className="flex-1 resize-none bg-transparent border-0 focus:outline-none text-sm text-gemini placeholder:text-gemini-weak min-h-[24px] max-h-40 py-1"
          />
          {running ? (
            <button
              onClick={onCancel}
              className="shrink-0 w-9 h-9 rounded-lg bg-red-500 hover:bg-red-600 text-white flex items-center justify-center transition-colors"
              title="停止"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!input.trim() && files.length === 0}
              className={cn(
                'shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-all',
                input.trim() || files.length > 0
                  ? 'bg-gemini-gradient text-white shadow-md hover:opacity-90'
                  : 'bg-gemini-soft text-gemini-weak cursor-not-allowed',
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
