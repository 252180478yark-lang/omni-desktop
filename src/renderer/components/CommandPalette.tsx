import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import {
  Search, Plus, MessageSquare, BookOpen, Sparkles, Workflow, Package,
  BarChart3, Coins, Sun, Moon, Settings, CornerDownLeft, ArrowUp, ArrowDown,
} from 'lucide-react'
import { cn } from '@/lib/cn'
import { useTabStore, PRESET_TABS } from '@/hooks/useTabStore'
import { useDarkMode } from '@/hooks/useDarkMode'
import type { SessionState } from '@shared/types'

interface Props {
  open: boolean
  onClose: () => void
  /** 当前 session id (新建/切换时调用 setCurrentId) */
  currentId: string | null
  onSelectSession: (id: string | null) => void
  onOpenSettings: () => void
  /** 流内技能菜单卡: 选中「技能菜单」命令后关 palette、在消息流里插全菜单卡 */
  onOpenSkillMenu: () => void
}

interface Command {
  id: string
  label: string
  hint?: string
  /** 用于 fuzzy match 的关键词 (label 已包含, 这里加拼音/英文别名提高命中率) */
  keywords?: string
  icon: ComponentType<{ className?: string }>
  /** 执行后是否关掉 palette (默认 true) */
  closeAfter?: boolean
  action: () => void | Promise<void>
}

/**
 * 切片 6: ⌘K (Win 上 Ctrl+K) 命令面板
 *
 * 命令分两段:
 * - 固定命令 (10 条): 新对话 / 切深浅主题 / 打开 6 个 preset tab / 打开设置 / 回 Agent
 * - 动态命令: 最近 5 条 session (按 updated_at 倒序), label 拼前缀 "切换到 …"
 *
 * 交互:
 * - 顶部搜索 input 自动 focus
 * - ↑↓ 切 active
 * - Enter 执行 active
 * - Esc 关 (全局 hook 在 ChatLayout)
 * - 点 backdrop 关
 *
 * 风格参考 VS Code Cmd+Shift+P / Linear Cmd+K — claude 米白底 + 锈橙 accent.
 */
export function CommandPalette({ open, onClose, currentId, onSelectSession, onOpenSettings, onOpenSkillMenu }: Props) {
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const [sessions, setSessions] = useState<SessionState[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const { createTabFromPreset, switchTab } = useTabStore()
  const { resolved, setTheme } = useDarkMode()

  // 每次打开 reset query + activeIdx + 拉最新 sessions
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIdx(0)
    // 拉最近 sessions (复用 listSessions API; Sidebar 也用这个)
    window.api.listSessions().then(setSessions).catch(() => undefined)
    // focus 输入框 (下个 tick, 等 modal 挂上)
    setTimeout(() => inputRef.current?.focus(), 0)
  }, [open])

  /** 固定命令清单 (按 label fuzzy 过滤) */
  const fixedCommands: Command[] = useMemo(() => {
    const list: Command[] = [
      {
        id: 'new-session',
        label: '新对话',
        hint: '开一个空的 session',
        keywords: 'new session chat 新建 对话',
        icon: Plus,
        action: async () => {
          const s = await window.api.createSession({})
          onSelectSession(s.id)
        },
      },
      {
        id: 'skill-menu',
        label: '技能菜单',
        hint: '在对话里选技能、填参数、直接跑 (Ctrl+J)',
        keywords: 'skill picker menu run 技能 菜单 面板 j',
        icon: Sparkles,
        action: () => onOpenSkillMenu(),
      },
    ]
    // preset tabs 6 个 (icon 跟着 preset)
    const PRESET_ICON_MAP: Record<string, ComponentType<{ className?: string }>> = {
      BookOpen, Sparkles, Workflow, Package, BarChart3, Coins,
    }
    for (const p of PRESET_TABS) {
      const Icon = PRESET_ICON_MAP[p.icon]
      if (!Icon) continue   // sidebar 那 9 个 preset 里这里只显主流的 6 个
      list.push({
        id: `tab-${p.key}`,
        label: `打开${p.label}`,
        hint: p.path,
        keywords: `tab open ${p.label} ${p.key} ${p.path}`,
        icon: Icon,
        action: () => createTabFromPreset(p.key),
      })
    }
    list.push({
      id: 'back-to-agent',
      label: '回到 Agent 对话',
      hint: '隐藏所有工作台 tab',
      keywords: 'agent back home chat 主页',
      icon: MessageSquare,
      action: () => switchTab(null),
    })
    list.push({
      id: 'theme-light',
      label: '切换浅色主题',
      hint: resolved === 'light' ? '当前已是浅色' : '亮色背景',
      keywords: 'theme light 浅色 亮色',
      icon: Sun,
      action: () => setTheme('light'),
    })
    list.push({
      id: 'theme-dark',
      label: '切换深色主题',
      hint: resolved === 'dark' ? '当前已是深色' : '暗黑背景',
      keywords: 'theme dark 深色 暗色',
      icon: Moon,
      action: () => setTheme('dark'),
    })
    list.push({
      id: 'settings',
      label: '设置',
      hint: '打开设置面板',
      keywords: 'settings preferences 设置 偏好',
      icon: Settings,
      action: () => onOpenSettings(),
    })
    return list
  }, [createTabFromPreset, switchTab, setTheme, resolved, onSelectSession, onOpenSettings, onOpenSkillMenu])

  /** 最近 session (倒序 5 条; 排除当前 session) */
  const sessionCommands: Command[] = useMemo(() => {
    return sessions
      .filter((s) => s.id !== currentId)
      .slice(0, 5)
      .map((s) => ({
        id: `session-${s.id}`,
        label: `切换到 ${s.title || '新对话'}`,
        hint: s.last_message_preview || `${s.message_count} 条消息`,
        keywords: `switch session ${s.title || ''} ${s.last_message_preview || ''}`,
        icon: MessageSquare,
        action: () => onSelectSession(s.id),
      }))
  }, [sessions, currentId, onSelectSession])

  /** 过滤后的最终列表 (固定 + session); fuzzy = label/keywords 包含 query (大小写不敏感) */
  const filtered: Command[] = useMemo(() => {
    const all = [...fixedCommands, ...sessionCommands]
    const q = query.trim().toLowerCase()
    if (!q) return all
    return all.filter((c) => {
      const hay = `${c.label} ${c.keywords || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [fixedCommands, sessionCommands, query])

  // query 变化时 reset activeIdx (防 idx 越界)
  useEffect(() => { setActiveIdx(0) }, [query])

  // active 滚到可视区
  useEffect(() => {
    if (!listRef.current) return
    const el = listRef.current.querySelector<HTMLElement>(`[data-cmd-idx="${activeIdx}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx])

  if (!open) return null

  const runActive = async () => {
    const cmd = filtered[activeIdx]
    if (!cmd) return
    try {
      await cmd.action()
    } finally {
      if (cmd.closeAfter !== false) onClose()
    }
  }

  const handleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => Math.min(filtered.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      runActive()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-xl rounded-claude-lg overflow-hidden',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-2xl shadow-black/30',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 搜索框 */}
        <div className={cn(
          'flex items-center gap-2 px-3 h-12',
          'border-b border-claude-border dark:border-claude-borderDark',
        )}>
          <Search className="w-4 h-4 text-claude-textSoft dark:text-claude-textSoftDark shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKey}
            placeholder="输命令或最近对话…"
            className={cn(
              'flex-1 bg-transparent border-0 focus:outline-none text-sm py-1',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
            )}
          />
          <kbd className={cn(
            'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0',
            'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
            'text-claude-textWeak dark:text-claude-textWeakDark',
            'border border-claude-border dark:border-claude-borderDark',
          )}>
            esc
          </kbd>
        </div>

        {/* 命令列表 */}
        <div ref={listRef} className="max-h-[50vh] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
              没找到匹配命令
            </div>
          ) : (
            filtered.map((c, idx) => {
              const Icon = c.icon
              const isActive = idx === activeIdx
              return (
                <button
                  key={c.id}
                  data-cmd-idx={idx}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={runActive}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2 text-left transition-colors',
                    isActive
                      ? 'bg-claude-accentBg dark:bg-claude-accentBgDark'
                      : 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                  )}
                >
                  <Icon className={cn(
                    'w-4 h-4 shrink-0',
                    isActive
                      ? 'text-claude-accent dark:text-claude-accentDark'
                      : 'text-claude-textSoft dark:text-claude-textSoftDark',
                  )} />
                  <div className="flex-1 min-w-0">
                    <div className={cn(
                      'text-sm truncate',
                      isActive
                        ? 'text-claude-text dark:text-claude-textDark font-medium'
                        : 'text-claude-text dark:text-claude-textDark',
                    )}>
                      {c.label}
                    </div>
                    {c.hint && (
                      <div className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark truncate">
                        {c.hint}
                      </div>
                    )}
                  </div>
                  {isActive && (
                    <CornerDownLeft className="w-3 h-3 text-claude-accent dark:text-claude-accentDark shrink-0" />
                  )}
                </button>
              )
            })
          )}
        </div>

        {/* 底栏 hint */}
        <div className={cn(
          'flex items-center gap-3 px-3 h-8 text-[10px]',
          'border-t border-claude-border dark:border-claude-borderDark',
          'text-claude-textWeak dark:text-claude-textWeakDark',
          'bg-claude-bgSoft/60 dark:bg-claude-bgSoftDark/60',
        )}>
          <span className="inline-flex items-center gap-1">
            <ArrowUp className="w-3 h-3" />
            <ArrowDown className="w-3 h-3" />
            上下切
          </span>
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="w-3 h-3" />
            执行
          </span>
          <span className="inline-flex items-center gap-1">
            esc 关
          </span>
          <span className="ml-auto">{filtered.length} 条</span>
        </div>
      </div>
    </div>
  )
}
