import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { User2 } from 'lucide-react'
import { Logo } from './Logo'
import { cn } from '@/lib/cn'

interface Props {
  role: 'user' | 'assistant'
  text: string
  streaming?: boolean
}

export function MessageBubble({ role, text, streaming }: Props) {
  if (role === 'user') {
    return (
      <div className="flex gap-3 max-w-3xl self-end flex-row-reverse">
        <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
          <User2 className="w-4 h-4" />
        </div>
        <div className={cn(
          'rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed',
          'bg-indigo-50 dark:bg-indigo-950 text-gemini border border-indigo-100 dark:border-indigo-900',
        )}>
          {text}
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-3 max-w-3xl self-start">
      <div className="w-8 h-8 shrink-0 flex items-center justify-center">
        <Logo size={28} />
      </div>
      <div className="prose prose-sm dark:prose-invert max-w-none text-gemini leading-relaxed flex-1 min-w-0">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
        {streaming && <span className="inline-block w-2 h-4 ml-0.5 bg-indigo-500 animate-cursor-blink" />}
      </div>
    </div>
  )
}
