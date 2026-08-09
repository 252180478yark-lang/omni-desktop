import { useEffect, useState } from 'react'
import {
  Plus, Settings, Trash2, Sun, Moon, Power, PowerOff, RefreshCw, Wrench,
  BookOpen, Sparkles, Workflow, Package, BarChart3, Coins,
  ScrollText, Radar, GitBranch, Bug, LineChart, KeyRound,
  type LucideIcon,
} from 'lucide-react'
import { Logo } from './Logo'
import { cn } from '@/lib/cn'
import { useDarkMode } from '@/hooks/useDarkMode'
import { useTabStore, PRESET_TABS } from '@/hooks/useTabStore'
import type { SessionState } from '@shared/types'

const SIDEBAR_ICON_MAP: Record<string, LucideIcon> = {
  BookOpen, Sparkles, Workflow, Package, BarChart3,
  Coins, ScrollText, Radar, GitBranch,
}

type OmniStatus = {
  backend: 'up' | 'down' | 'unknown'
  frontend: 'up' | 'down' | 'unknown'
  backendDetail?: string
  frontendDetail?: string
}

interface Props {
  currentId: string | null
  onSelect: (id: string) => void
  onOpenSettings: () => void
  // Bug 记忆库 phase A+ (2026-05-28)
  onOpenBugLibrary: () => void
  // 原生分析界面 MVP (蓝图 §6, 2026-06-02)
  onOpenAnalysis: () => void
  analysisActive: boolean
  // 平台登录面板 (2026-06-03)
  onOpenPlatformLogin: () => void
  // 技能与工具中心 (2026-06-12, ✨ 技能菜单 + 🧰 工具全集整合): 此入口定位全部工具组
  onOpenToolCatalog: () => void
}

/** 取 session title 的第一个非空字符作为折叠态的缩写 (中文/英文都行) */
function firstChar(title: string | null | undefined): string {
  if (!title) return '·'
  const trimmed = title.trim()
  return trimmed.length > 0 ? Array.from(trimmed)[0] : '·'
}

/** "5 分钟前" / "1 小时前" / "昨天" / "5/14" 风格相对时间 */
function relativeTime(iso: string): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const min = diff / 60000
  if (min < 1) return '刚刚'
  if (min < 60) return `${Math.floor(min)}分前`
  const h = min / 60
  if (h < 24) return `${Math.floor(h)}小时前`
  const d = h / 24
  if (d < 2) return '昨天'
  if (d < 7) return `${Math.floor(d)}天前`
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

/** 把预览压成 4 个字符 (聊天 sidebar 用) */
function shortPreview(s: string | null | undefined, n: number = 6): string {
  if (!s) return ''
  const trimmed = s.trim().replace(/\s+/g, ' ')
  return trimmed.length > n ? trimmed.slice(0, n) + '…' : trimmed
}

export function Sidebar({ currentId, onSelect, onOpenSettings, onOpenBugLibrary, onOpenAnalysis, analysisActive, onOpenPlatformLogin, onOpenToolCatalog }: Props) {
  const [list, setList] = useState<SessionState[]>([])
  const [hovered, setHovered] = useState(false)
  const [omni, setOmni] = useState<OmniStatus>({ backend: 'unknown', frontend: 'unknown' })
  const [omniBusy, setOmniBusy] = useState<'starting' | 'stopping' | null>(null)
  const { resolved, setTheme } = useDarkMode()
  const { tabs: openTabs, createTabFromPreset } = useTabStore()

  const refresh = async () => {
    const data = await window.api.listSessions()
    setList(data)
  }
  useEffect(() => {
    refresh()
    // 每 30s 软刷一次, 让"5 分钟前"标签和新对话进度自然更新
    const t = setInterval(refresh, 30_000)
    return () => clearInterval(t)
  }, [])

  // omni 服务状态轮询: 10s 一次
  useEffect(() => {
    let cancelled = false
    const tick = async () => {
      const s = await window.api.omniStatus()
      if (cancelled) return
      setOmni(s)
    }
    tick()
    const interval = setInterval(tick, 10_000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  const handleOmniStart = async () => {
    setOmniBusy('starting')
    try {
      const r = await window.api.omniStart()
      if (!r.ok) alert(`启动失败: ${r.error || '未知'}`)
      setTimeout(async () => {
        const s = await window.api.omniStatus()
        setOmni(s)
      }, 30_000)
    } finally {
      setOmniBusy(null)
    }
  }

  const handleOmniStop = async () => {
    if (!confirm('关闭 omni 后端 + frontend dev?')) return
    setOmniBusy('stopping')
    try {
      const r = await window.api.omniStop()
      if (!r.ok) alert(`关闭失败: ${r.error || '未知'}`)
      setTimeout(async () => {
        const s = await window.api.omniStatus()
        setOmni(s)
      }, 5_000)
    } finally {
      setOmniBusy(null)
    }
  }

  const handleOmniRefresh = async () => {
    const s = await window.api.omniStatus()
    setOmni(s)
  }

  const omniRunning = omni.backend === 'up' && omni.frontend === 'up'
  const omniPartial = (omni.backend === 'up') !== (omni.frontend === 'up')
  const dotColor = omniRunning ? 'bg-claude-success' : omniPartial ? 'bg-claude-warning' : 'bg-claude-textWeak'
  const dotTitle = `后端 ${omni.backend} · frontend ${omni.frontend}`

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
        'h-full flex flex-col bg-claude-bgSoft dark:bg-claude-bgSoftDark',
        'border-r border-claude-border dark:border-claude-borderDark',
        'transition-all duration-200 ease-out z-10',
        expanded ? 'w-64' : 'w-16',
      )}
    >
      {/* === 顶部 logo === */}
      <div
        className={cn(
          'px-3 h-14 flex items-center gap-2.5 shrink-0',
          'border-b border-claude-border dark:border-claude-borderDark',
        )}
      >
        <Logo size={26} />
        {expanded && (
          <div className="flex flex-col min-w-0 leading-tight">
            <span className="text-sm font-semibold text-claude-text dark:text-claude-textDark">omni</span>
            <span className="text-[10px] text-claude-textSoft dark:text-claude-textSoftDark">
              和田宽 · agent
            </span>
          </div>
        )}
      </div>

      {/* === 新对话按钮 === */}
      <div className="px-3 py-3">
        <button
          onClick={createNew}
          className={cn(
            'w-full h-9 inline-flex items-center gap-2 rounded-claude-md text-xs font-medium',
            'bg-claude-accent dark:bg-claude-accentDark text-white',
            'hover:opacity-90 transition-opacity shadow-sm',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '新对话' : undefined}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {expanded && <span>新对话</span>}
        </button>
      </div>

      {/* === 原生分析界面入口 (蓝图 §6 看见+决策) === */}
      <div className="px-3 pb-2">
        <button
          onClick={onOpenAnalysis}
          className={cn(
            'w-full h-8 inline-flex items-center gap-2 rounded-claude-md text-xs font-medium',
            'transition-colors',
            analysisActive
              ? 'bg-claude-accentBg dark:bg-claude-accentBgDark text-claude-accent dark:text-claude-accentDark'
              : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-card dark:hover:bg-claude-cardDark',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '📊 分析 — 看见 + 决策' : undefined}
        >
          <LineChart className="w-4 h-4 shrink-0" />
          {expanded && <span>📊 分析</span>}
        </button>
      </div>

      {/* === 对话列表 === */}
      {expanded && (
        <div className="px-3 mb-1 text-[10px] uppercase tracking-wide text-claude-textWeak dark:text-claude-textWeakDark font-medium">
          最近对话
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
        {list.length === 0 && expanded && (
          <div className="px-2 py-3 text-xs text-claude-textWeak dark:text-claude-textWeakDark italic">
            还没对话, 点上方新建一个
          </div>
        )}
        {list.map((s) => {
          const isActive = currentId === s.id
          const ch = firstChar(s.title)
          return (
            <button
              key={s.id}
              onClick={() => onSelect(s.id)}
              className={cn(
                'w-full text-left rounded-claude-md group transition-colors',
                'flex items-start gap-2.5',
                expanded ? 'px-2 py-2' : 'p-1.5 justify-center',
                isActive
                  ? 'bg-claude-accentBg dark:bg-claude-accentBgDark text-claude-text dark:text-claude-textDark'
                  : 'hover:bg-claude-card dark:hover:bg-claude-cardDark text-claude-textSoft dark:text-claude-textSoftDark',
              )}
              title={!expanded ? s.title : undefined}
            >
              {/* 折叠态: 首字 + 活跃点 / 展开态: 首字方块 + title + 预览 + 元 */}
              <div
                className={cn(
                  'relative shrink-0 inline-flex items-center justify-center rounded-claude-sm',
                  'w-7 h-7 text-[11px] font-medium',
                  isActive
                    ? 'bg-claude-accent dark:bg-claude-accentDark text-white'
                    : 'bg-claude-card dark:bg-claude-cardDark text-claude-textSoft dark:text-claude-textSoftDark border border-claude-border dark:border-claude-borderDark',
                )}
              >
                <span className="truncate max-w-[1.4em]">{ch}</span>
                {!expanded && isActive && (
                  <span className="absolute -right-0.5 -bottom-0.5 w-1.5 h-1.5 rounded-full bg-claude-accent dark:bg-claude-accentDark ring-2 ring-claude-bgSoft dark:ring-claude-bgSoftDark" />
                )}
              </div>

              {expanded && (
                <>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'text-xs truncate flex-1',
                          isActive
                            ? 'font-medium text-claude-text dark:text-claude-textDark'
                            : 'text-claude-text dark:text-claude-textDark',
                        )}
                      >
                        {s.title || '新对话'}
                      </span>
                      <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark shrink-0">
                        {relativeTime(s.updated_at || s.created_at)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] text-claude-textSoft dark:text-claude-textSoftDark truncate flex-1">
                        {shortPreview(s.last_message_preview, 18) || '尚无消息'}
                      </span>
                      {s.message_count > 0 && (
                        <span
                          className={cn(
                            'shrink-0 inline-flex items-center gap-0.5 px-1 rounded',
                            'text-[9px] text-claude-textWeak dark:text-claude-textWeakDark',
                            'bg-claude-bg dark:bg-claude-bgDark',
                          )}
                          title={`${s.message_count} 条消息`}
                        >
                          <Wrench className="w-2.5 h-2.5" />
                          {s.message_count}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); removeOne(s.id) }}
                    className="opacity-0 group-hover:opacity-100 shrink-0 mt-0.5 text-claude-textWeak hover:text-claude-error transition-opacity"
                    title="删除对话"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </button>
          )
        })}
      </div>

      {/* === 工作台 (打开 omni 子页面) === */}
      <div className="px-2 py-2 border-t border-claude-border dark:border-claude-borderDark shrink-0">
        {expanded && (
          <div className="text-[10px] uppercase tracking-wide text-claude-textWeak dark:text-claude-textWeakDark px-2 mb-1 font-medium">
            工作台
          </div>
        )}
        <div className="space-y-0.5 max-h-[35vh] overflow-y-auto">
          {PRESET_TABS.map((p) => {
            const Icon = SIDEBAR_ICON_MAP[p.icon]
            const isOpen = openTabs.some((t) => t.path === p.path)
            return (
              <button
                key={p.key}
                onClick={() => { createTabFromPreset(p.key).catch(console.error) }}
                className={cn(
                  'w-full inline-flex items-center gap-2 rounded-claude-sm text-xs',
                  'text-claude-textSoft dark:text-claude-textSoftDark',
                  'hover:bg-claude-card dark:hover:bg-claude-cardDark hover:text-claude-text dark:hover:text-claude-textDark',
                  'transition-colors',
                  expanded ? 'px-2 py-1.5 justify-start' : 'p-1.5 justify-center',
                )}
                title={!expanded ? p.label : p.path}
              >
                <div className="relative shrink-0">
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  {isOpen && (
                    <span className="absolute -right-1 -top-1 w-1.5 h-1.5 rounded-full bg-claude-success" />
                  )}
                </div>
                {expanded && <span className="flex-1 text-left truncate">{p.label}</span>}
                {expanded && isOpen && (
                  <span className="w-1.5 h-1.5 rounded-full bg-claude-success shrink-0" />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* === 底部 omni 服务 + 主题 + 设置 === */}
      <div className="px-3 py-3 border-t border-claude-border dark:border-claude-borderDark space-y-1 shrink-0">
        {/* omni 服务状态 + 启停 */}
        <div
          className={cn(
            'w-full inline-flex items-center gap-2 rounded-claude-sm text-xs',
            expanded ? 'px-2 py-1 justify-start' : 'justify-center',
          )}
          title={!expanded ? dotTitle : undefined}
        >
          <span className={cn('shrink-0 w-2 h-2 rounded-full', dotColor)} />
          {expanded && (
            <>
              <span className="text-claude-textSoft dark:text-claude-textSoftDark flex-1">
                omni {omniRunning ? '运行中' : omniPartial ? '部分启' : '未启动'}
              </span>
              <button
                onClick={handleOmniRefresh}
                className="shrink-0 p-1 rounded hover:bg-claude-card dark:hover:bg-claude-cardDark text-claude-textWeak hover:text-claude-textSoft"
                title={dotTitle}
              >
                <RefreshCw className="w-3 h-3" />
              </button>
              {omniRunning ? (
                <button
                  onClick={handleOmniStop}
                  disabled={omniBusy !== null}
                  className="shrink-0 p-1 rounded hover:bg-claude-accentBg dark:hover:bg-claude-accentBgDark text-claude-error disabled:opacity-50"
                  title="关闭 omni"
                >
                  <PowerOff className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={handleOmniStart}
                  disabled={omniBusy !== null}
                  className="shrink-0 p-1 rounded hover:bg-claude-accentBg dark:hover:bg-claude-accentBgDark text-claude-success disabled:opacity-50"
                  title="启动 omni"
                >
                  <Power className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>

        <button
          onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}
          className={cn(
            'w-full h-8 inline-flex items-center gap-2 rounded-claude-sm text-xs',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:bg-claude-card dark:hover:bg-claude-cardDark',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '切换主题' : undefined}
        >
          {resolved === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {expanded && <span>{resolved === 'dark' ? '浅色' : '深色'}</span>}
        </button>

        <button
          onClick={onOpenPlatformLogin}
          className={cn(
            'w-full h-8 inline-flex items-center gap-2 rounded-claude-sm text-xs',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:bg-claude-card dark:hover:bg-claude-cardDark',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '🔑 平台登录 — 云图/罗盘/抖店扫码' : undefined}
        >
          <KeyRound className="w-4 h-4" />
          {expanded && <span>🔑 平台登录</span>}
        </button>

        <button
          onClick={onOpenToolCatalog}
          className={cn(
            'w-full h-8 inline-flex items-center gap-2 rounded-claude-sm text-xs',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:bg-claude-card dark:hover:bg-claude-cardDark',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '🧰 技能与工具 — 业务技能填参数发对话 / MCP tool 直接跑' : undefined}
        >
          <Wrench className="w-4 h-4" />
          {expanded && <span>🧰 技能与工具</span>}
        </button>

        <button
          onClick={onOpenBugLibrary}
          className={cn(
            'w-full h-8 inline-flex items-center gap-2 rounded-claude-sm text-xs',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:bg-claude-card dark:hover:bg-claude-cardDark',
            expanded ? 'px-3 justify-start' : 'justify-center',
          )}
          title={!expanded ? '🐛 Bug 库 — 记修了再犯的坑' : undefined}
        >
          <Bug className="w-4 h-4" />
          {expanded && <span>🐛 Bug 库</span>}
        </button>

        <button
          onClick={onOpenSettings}
          className={cn(
            'w-full h-8 inline-flex items-center gap-2 rounded-claude-sm text-xs',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:bg-claude-card dark:hover:bg-claude-cardDark',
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
