import { useEffect, useState } from 'react'
import { Package, Store, Video, ChartBar } from 'lucide-react'
import { Logo } from './Logo'
import { useGreeting } from '@/hooks/useGreeting'
import { cn } from '@/lib/cn'

interface Props {
  onPickPrompt: (prompt: string) => void
}

interface PromptSuggestion {
  icon: React.ComponentType<{ className?: string }>
  title: string
  prompt: string
  bgClass: string
  iconClass: string
}

const SUGGESTIONS: PromptSuggestion[] = [
  {
    icon: Package,
    title: '诊断一个 SKU',
    prompt: '帮我诊断 SKU-367991-0002 当前的健康度（成本、利润、数据、历史决策）',
    bgClass: 'bg-indigo-50 dark:bg-indigo-950 hover:bg-indigo-100 dark:hover:bg-indigo-900',
    iconClass: 'text-indigo-500',
  },
  {
    icon: Store,
    title: '今天店铺怎么样',
    prompt: '看一下今天店铺的大盘数据，有什么异动吗',
    bgClass: 'bg-purple-50 dark:bg-purple-950 hover:bg-purple-100 dark:hover:bg-purple-900',
    iconClass: 'text-purple-500',
  },
  {
    icon: Video,
    title: '写一个 SKU 脚本',
    prompt: '帮 SKU-367991-0002 写一个种草视频脚本',
    bgClass: 'bg-blue-50 dark:bg-blue-950 hover:bg-blue-100 dark:hover:bg-blue-900',
    iconClass: 'text-blue-500',
  },
  {
    icon: ChartBar,
    title: '看投放复盘',
    prompt: '最近 7 天的投放复盘怎么样',
    bgClass: 'bg-pink-50 dark:bg-pink-950 hover:bg-pink-100 dark:hover:bg-pink-900',
    iconClass: 'text-pink-500',
  },
]

export function WelcomeScreen({ onPickPrompt }: Props) {
  const greeting = useGreeting()
  const [username, setUsername] = useState('Boss')
  useEffect(() => {
    window.api.getSettings().then((s) => setUsername(s.username || 'Boss'))
  }, [])

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 pb-8">
      <Logo size={64} className="mb-8" />
      <h1 className="text-4xl font-semibold mb-2">
        <span className="text-gemini-gradient">{greeting}，{username}</span>
      </h1>
      <p className="text-gemini-soft text-sm mb-12">今天想跟 omni 聊点啥？</p>

      <div className="grid grid-cols-2 gap-3 max-w-2xl w-full">
        {SUGGESTIONS.map((s, i) => {
          const Icon = s.icon
          return (
            <button
              key={i}
              onClick={() => onPickPrompt(s.prompt)}
              className={cn(
                'group flex items-start gap-3 px-4 py-4 rounded-2xl text-left',
                'border border-gemini transition-all',
                s.bgClass,
              )}
            >
              <Icon className={cn('w-5 h-5 shrink-0 mt-0.5', s.iconClass)} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gemini">{s.title}</div>
                <div className="text-xs text-gemini-soft mt-1 line-clamp-2">{s.prompt}</div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
