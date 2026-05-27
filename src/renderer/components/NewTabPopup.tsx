// src/renderer/components/NewTabPopup.tsx
//
// BrowserView 整合 切片 2: "+" 按钮的 popup
// 列 9 个预设 + 自由路径输入. 点预设 → 用 createTabFromPreset(); 自由路径 →
// createTabFromPath().
import { useState } from 'react'
import {
  X, BookOpen, Sparkles, Workflow, Package, BarChart3, Coins,
  ScrollText, Radar, GitBranch, Globe,
  type LucideIcon,
} from 'lucide-react'
import { PRESET_TABS, useTabStore } from '@/hooks/useTabStore'
import { cn } from '@/lib/cn'

interface Props {
  open: boolean
  onClose: () => void
}

const ICON_MAP: Record<string, LucideIcon> = {
  BookOpen, Sparkles, Workflow, Package, BarChart3,
  Coins, ScrollText, Radar, GitBranch, Globe,
}

export function NewTabPopup({ open, onClose }: Props) {
  const { createTabFromPreset, createTabFromPath } = useTabStore()
  const [customPath, setCustomPath] = useState('')
  const [customLabel, setCustomLabel] = useState('')

  if (!open) return null

  const handlePreset = async (presetKey: string) => {
    await createTabFromPreset(presetKey)
    onClose()
  }

  const handleCustom = async () => {
    if (!customPath.trim()) return
    await createTabFromPath(customLabel.trim() || customPath, customPath.trim())
    setCustomPath('')
    setCustomLabel('')
    onClose()
  }

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-20 px-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-gemini-card border border-gemini shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-gemini flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gemini">新建 tab</h2>
          <button onClick={onClose} className="text-gemini-soft hover:text-gemini">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <div className="text-xs text-gemini-weak mb-2">预设页面</div>
            <div className="grid grid-cols-3 gap-2">
              {PRESET_TABS.map((p) => {
                const Icon = ICON_MAP[p.icon] || Globe
                return (
                  <button
                    key={p.key}
                    onClick={() => handlePreset(p.key)}
                    className={cn(
                      'flex flex-col items-center gap-1.5 px-2 py-3 rounded-lg',
                      'bg-gemini border border-gemini hover:border-indigo-300 hover:bg-indigo-50',
                      'dark:hover:bg-indigo-950 dark:hover:border-indigo-700',
                      'text-gemini transition-colors',
                    )}
                    title={p.path}
                  >
                    <Icon className="w-4 h-4 text-indigo-500" />
                    <span className="text-xs truncate w-full text-center">{p.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="border-t border-gemini pt-3">
            <div className="text-xs text-gemini-weak mb-2">自定义 (相对路径)</div>
            <div className="space-y-2">
              <input
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="标签名 (可选)"
                className="w-full px-3 py-1.5 text-xs rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
              <input
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCustom() }}
                placeholder="/custom-page?id=123"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
              <button
                onClick={handleCustom}
                disabled={!customPath.trim()}
                className="w-full px-3 py-1.5 text-xs rounded-lg bg-indigo-500 text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                打开 tab
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
