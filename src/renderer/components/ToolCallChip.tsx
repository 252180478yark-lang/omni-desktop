import { Loader2, CheckCircle2, XCircle, Wrench } from 'lucide-react'
import { useState } from 'react'
import { JsonAttachment } from './attachments/JsonAttachment'
import { cn } from '@/lib/cn'

interface Props {
  toolName: string
  args: Record<string, unknown> | undefined
  status: 'pending' | 'completed' | 'error'
}

export function ToolCallChip({ toolName, args, status }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <div className="inline-flex flex-col items-start gap-1 max-w-2xl">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs transition-colors',
          'bg-gemini-card border border-gemini hover:border-indigo-300',
          'text-gemini-soft',
        )}
      >
        <Wrench className="w-3 h-3 text-indigo-500" />
        <span className="font-medium text-gemini">{toolName}</span>
        {status === 'pending' && (
          <Loader2 className="w-3 h-3 animate-spinner-rotate text-indigo-500" />
        )}
        {status === 'completed' && <CheckCircle2 className="w-3 h-3 text-emerald-500" />}
        {status === 'error' && <XCircle className="w-3 h-3 text-red-500" />}
      </button>
      {open && args && <JsonAttachment data={args} />}
    </div>
  )
}
