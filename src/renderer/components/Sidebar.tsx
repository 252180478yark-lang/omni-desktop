import { useEffect, useState } from 'react'
import { Plus, Settings, MessageSquare, Trash2, Sun, Moon } from 'lucide-react'
import { Logo } from './Logo'
import { cn } from '@/lib/cn'
import { useDarkMode } from '@/hooks/useDarkMode'
import type { SessionState } from '@shared/types'

interface Props {
  currentId: string | null
  onSelect: (id: string) => void
  onOpenSettings: () => void
}

export function Sidebar({ currentId, onSelect, onOpenSettings }: Props) {
  const [list, setList] = useState<SessionState[]>([])
  const [hovered, setHovered] = useState(false)
  const { resolved, setTheme } = useDarkMode()

  const refresh = async () => {
    const data = await window.api.listSessions()
    setList(data)
  }
  useEffect(() => { refresh() }, [])

  const createNew = async () => {
    const s = await window.api.createSession({})
    await refresh()
    onSelect(s.id)
  }

  const removeOne = async (id: string) => {
    if (!confirm('删除这个对话？')) return
    await window.api.deleteSession(id)
    await refresh()
    if (currentId === id) onSelect('')
  }

  const expanded = hovered

  return (
    <aside
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        'h-screen flex flex-col bg-gemini-soft border-r border-gemini transition-all duration-200 ease-out z-10',
        expanded ? 'w-60' : 'w-16',
      )}
    >
      <div className="px-3 h-14 flex items-center gap-3 border-b border-gemini shrink-0">
        <Logo size={28} />
        {expanded && <span className="text-sm font-medium text-gemini">omni</span>}
      </div>

      <div className="px-3 py-3">
        <button
          onClick={createNew}
          className={cn(
            'w-full h-9 inline-flex items-center gap-2 rounded-xl text-xs',
            'bg-gemini-gradient text-white shadow-gemini',
            'hover:opacity-90 transition-opacity',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {expanded && <span>新对话</span>}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
        {list.map((s) => (
          <button
            key={s.id}
            onClick={() => onSelect(s.id)}
            className={cn(
              'w-full text-left px-2 py-2 rounded-lg flex items-center gap-2 group transition-colors',
              currentId === s.id
                ? 'bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300'
                : 'hover:bg-gemini-card text-gemini-soft',
            )}
            title={!expanded ? s.title : undefined}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            {expanded && (
              <>
                <div className="flex-1 min-w-0">
                  <div className="text-xs truncate">{s.title}</div>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); removeOne(s.id) }}
                  className="opacity-0 group-hover:opacity-100 hover:text-red-500 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}
          </button>
        ))}
      </div>

      <div className="px-3 py-3 border-t border-gemini space-y-1 shrink-0">
        <button
          onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
          className={cn(
            'w-full h-9 inline-flex items-center gap-2 rounded-lg text-xs text-gemini-soft hover:bg-gemini-card',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '切换主题' : undefined}
        >
          {resolved === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {expanded && <span>{resolved === 'dark' ? '浅色' : '深色'}</span>}
        </button>
        <button
          onClick={onOpenSettings}
          className={cn(
            'w-full h-9 inline-flex items-center gap-2 rounded-lg text-xs text-gemini-soft hover:bg-gemini-card',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '设置' : undefined}
        >
          <Settings className="w-4 h-4" />
          {expanded && <span>设置</span>}
        </button>
      </div>
    </aside>
  )
}
