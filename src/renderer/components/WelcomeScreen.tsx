import { useEffect, useState } from 'react'
import { Package, Store, Video, ChartBar, Zap } from 'lucide-react'
import { Logo } from './Logo'
import { useGreeting } from '@/hooks/useGreeting'
import { cn } from '@/lib/cn'

interface Props {
  onPickPrompt: (prompt: string) => void
  /** 技能选择器 (Ctrl+J 同款入口): 建议卡之上的主按钮 */
  onOpenSkillPicker?: () => void
}

interface PromptSuggestion {
  icon: React.ComponentType<{ className?: string }>
  title: string
  prompt: string
}

const SUGGESTIONS: PromptSuggestion[] = [
  {
    icon: Package,
    title: '诊断一个 SKU',
    prompt: '帮我诊断 SKU-367991-0002 当前的健康度（成本、利润、数据、历史决策）',
  },
  {
    icon: Store,
    title: '今天店铺怎么样',
    prompt: '看一下今天店铺的大盘数据，有什么异动吗',
  },
  {
    icon: Video,
    title: '写一个 SKU 脚本',
    prompt: '帮 SKU-367991-0002 写一个种草视频脚本',
  },
  {
    icon: ChartBar,
    title: '看投放复盘',
    prompt: '最近 7 天的投放复盘怎么样',
  },
]

export function WelcomeScreen({ onPickPrompt, onOpenSkillPicker }: Props) {
  const greeting = useGreeting()
  const [username, setUsername] = useState('Boss')
  useEffect(() => {
    window.api.getSettings().then((s) => setUsername(s.username || 'Boss'))
  }, [])

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 pb-8 bg-claude-bg dark:bg-claude-bgDark">
      <Logo size={56} className="mb-6" />
      <h1 className="text-3xl font-semibold mb-2 text-claude-text dark:text-claude-textDark">
        {greeting}，<span className="text-claude-accent dark:text-claude-accentDark">{username}</span>
      </h1>
      <p className="text-claude-textSoft dark:text-claude-textSoftDark text-sm mb-10">
        今天想跟 omni 聊点啥？
      </p>

      {onOpenSkillPicker && (
        <button
          onClick={onOpenSkillPicker}
          className={cn(
            'flex items-center justify-center gap-2 max-w-2xl w-full px-4 py-3 mb-3 rounded-claude-lg',
            'bg-claude-accent dark:bg-claude-accentDark text-white text-sm font-medium',
            'shadow-md hover:opacity-90 transition-all',
          )}
        >
          <Zap className="w-4 h-4" />
          技能面板 — 选技能、填参数、直接跑
          <kbd className="ml-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/20">Ctrl+J</kbd>
        </button>
      )}

      <div className="grid grid-cols-2 gap-3 max-w-2xl w-full">
        {SUGGESTIONS.map((s, i) => {
          const Icon = s.icon
          return (
            <button
              key={i}
              onClick={() => onPickPrompt(s.prompt)}
              className={cn(
                'group flex items-start gap-3 px-4 py-3.5 rounded-claude-lg text-left',
                'bg-claude-card dark:bg-claude-cardDark',
                'border border-claude-border dark:border-claude-borderDark',
                'hover:border-claude-accent dark:hover:border-claude-accentDark',
                'hover:shadow-md transition-all',
              )}
            >
              <Icon className="w-5 h-5 shrink-0 mt-0.5 text-claude-accent dark:text-claude-accentDark" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-claude-text dark:text-claude-textDark">
                  {s.title}
                </div>
                <div className="text-xs text-claude-textSoft dark:text-claude-textSoftDark mt-1 line-clamp-2">
                  {s.prompt}
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
