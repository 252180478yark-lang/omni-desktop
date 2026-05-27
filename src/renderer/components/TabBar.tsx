// src/renderer/components/TabBar.tsx
//
// BrowserView 整合 切片 2: 顶部 tab 栏
// 结构: [Agent | 已开 tab×N | +]
// - Agent 是特殊 placeholder, 永远存在; active 时右侧 BrowserView 全隐, agent 全宽
// - 已开 tab: icon + label (12 字符 truncate), hover 显 ✕
// - "+" 弹 NewTabPopup
// - active 视觉: 底部 underline + 加粗 + 浅高亮
import { useState } from 'react'
import {
  X, Plus, MessageSquare, BookOpen, Sparkles, Workflow, Package,
  BarChart3, Coins, ScrollText, Radar, GitBranch, Globe,
  type LucideIcon,
} from 'lucide-react'
import { useTabStore } from '@/hooks/useTabStore'
import { NewTabPopup } from './NewTabPopup'
import { cn } from '@/lib/cn'

const ICON_MAP: Record<string, LucideIcon> = {
  BookOpen, Sparkles, Workflow, Package, BarChart3,
  Coins, ScrollText, Radar, GitBranch, Globe, MessageSquare,
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s)

export function TabBar() {
  const { tabs, activeTabId, isAgentActive, switchTab, closeTab } = useTabStore()
  const [popupOpen, setPopupOpen] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  return (
    <>
      <div
        className={cn(
          'h-9 flex items-center px-2 gap-1 bg-gemini-soft border-b border-gemini',
          'overflow-x-auto select-none shrink-0',
        )}
        style={{ scrollbarWidth: 'thin' }}
      >
        {/* Agent placeholder tab */}
        <button
          onClick={() => switchTab(null)}
          className={cn(
            'h-7 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs whitespace-nowrap transition-colors',
            isAgentActive
              ? 'bg-gemini-card text-gemini font-medium border-b-2 border-indigo-500 -mb-px'
              : 'text-gemini-soft hover:bg-gemini-card',
          )}
        >
          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
          <span>Agent</span>
        </button>

        {/* 已开 tab */}
        {tabs.map((tab) => {
          const Icon = ICON_MAP[tab.icon || 'Globe'] || Globe
          const isActive = activeTabId === tab.id
          const isHovered = hoveredId === tab.id
          return (
            <div
              key={tab.id}
              onMouseEnter={() => setHoveredId(tab.id)}
              onMouseLeave={() => setHoveredId(null)}
              className="relative shrink-0"
            >
              <button
                onClick={() => switchTab(tab.id)}
                className={cn(
                  'h-7 inline-flex items-center gap-1.5 pl-2.5 pr-7 rounded-md text-xs whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-gemini-card text-gemini font-medium border-b-2 border-indigo-500 -mb-px'
                    : 'text-gemini-soft hover:bg-gemini-card',
                )}
                title={`${tab.label} (${tab.path})`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
                <span>{truncate(tab.label, 12)}</span>
              </button>
              {(isHovered || isActive) && (
                <button
                  onClick={(e) => { e.stopPropagation(); closeTab(tab.id) }}
                  className={cn(
                    'absolute right-1 top-1/2 -translate-y-1/2 p-0.5 rounded',
                    'hover:bg-red-100 dark:hover:bg-red-950 text-gemini-weak hover:text-red-500',
                  )}
                  title="关闭"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )
        })}

        {/* "+" 按钮 */}
        <button
          onClick={() => setPopupOpen(true)}
          className="h-7 w-7 inline-flex items-center justify-center shrink-0 rounded-md text-gemini-soft hover:bg-gemini-card hover:text-gemini"
          title="新建 tab"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
      <NewTabPopup open={popupOpen} onClose={() => setPopupOpen(false)} />
    </>
  )
}
