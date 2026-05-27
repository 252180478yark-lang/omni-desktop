// src/renderer/hooks/useTabStore.tsx
//
// BrowserView 整合 切片 2: tab state 管理
// 没装 zustand, 用 React Context + useState 实现一个简化版.
// 因为 ChatLayout + TabBar + Sidebar + BrowserViewBoundsSync 多处要共享 tab 状态,
// 直接 props 传太脏, 用 Context 提供.
//
// 设计:
// - tabs: TabInfo[] — 用户已打开的 tab (不含 agent placeholder)
// - activeTabId: string | null — 当前 active tab; null 表示切到 Agent (BrowserView 全隐藏)
// - isAgentActive: 派生字段, activeTabId === null
//
// 启动时 init() 从 main process 的 settings 拉一次, 用 settings.openTabs / activeTabId
// 还原 (main 那边也会 restoreTabs 把 BrowserView 都创回来). 这边的 state 是 renderer
// 真理 (label/icon 这些 main 不存的字段全在这).

import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react'
import type { TabInfo, RendererPushEvent } from '@shared/types'

export interface PresetTab {
  key: string
  label: string
  path: string
  icon: string  // lucide-react name
}

export const PRESET_TABS: PresetTab[] = [
  { key: 'knowledge', label: '知识库', path: '/knowledge', icon: 'BookOpen' },
  { key: 'content-studio', label: '内容工坊', path: '/content-studio', icon: 'Sparkles' },
  { key: 'sku-pipeline', label: 'SKU pipeline', path: '/sku-pipeline', icon: 'Workflow' },
  { key: 'products', label: 'SKU 列表', path: '/products', icon: 'Package' },
  { key: 'ad-review', label: '投放复盘', path: '/ad-review', icon: 'BarChart3' },
  { key: 'cost', label: 'cost 管理', path: '/cost', icon: 'Coins' },
  { key: 'agent-log', label: 'agent-log', path: '/agent-log', icon: 'ScrollText' },
  { key: 'scout', label: 'scout 任务', path: '/scout', icon: 'Radar' },
  { key: 'decisions', label: 'decisions', path: '/decisions', icon: 'GitBranch' },
]

const FRONTEND_BASE = 'http://localhost:3000'

/** 切片 5: BrowserView 加载失败时的错误信息 (per-tab). null 表示无错. */
export interface TabError {
  url: string
  errorCode: number
  errorDescription: string
}

interface TabStoreValue {
  tabs: TabInfo[]
  activeTabId: string | null
  isAgentActive: boolean
  /** 切片 5: 每个 tab 的加载错误状态 (null/缺失 = 加载成功); 错误的 tab key 进来 */
  tabErrors: Record<string, TabError | null>

  /** 启动时调一次, 从 main 拉 settings */
  init(): Promise<void>
  /** 从预设创建; 已存在同 path 的 tab 不重复创建, 直接 switch */
  createTabFromPreset(presetKey: string): Promise<void>
  /** 从自由 path 创建 */
  createTabFromPath(label: string, path: string, icon?: string): Promise<void>
  closeTab(id: string): Promise<void>
  /** 切到指定 tab. id === null 表示切回 Agent (隐藏所有 BrowserView). */
  switchTab(id: string | null): Promise<void>
  /** 切片 5: 触发某个 tab 重新加载它当前的 path (相当于 F5) */
  reloadTab(id: string): Promise<void>
}

const TabStoreContext = createContext<TabStoreValue | null>(null)

export function TabStoreProvider({ children }: { children: ReactNode }) {
  const [tabs, setTabs] = useState<TabInfo[]>([])
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [tabErrors, setTabErrors] = useState<Record<string, TabError | null>>({})

  const init = useCallback(async () => {
    const settings = await window.api.getSettings()
    const restored: TabInfo[] = settings.openTabs || []
    setTabs(restored)
    setActiveTabId(settings.activeTabId)
    // main 已经在 whenReady 时 restoreTabs(), 这里 renderer 状态对齐即可
  }, [])

  const createTabFromPreset = useCallback(async (presetKey: string) => {
    const preset = PRESET_TABS.find((p) => p.key === presetKey)
    if (!preset) return
    // 已开 → 直接 switch (不重新加载)
    const existing = tabs.find((t) => t.path === preset.path)
    if (existing) {
      await window.api.tabSwitch(existing.id)
      setActiveTabId(existing.id)
      return
    }
    const id = `${preset.key}-${Date.now()}`
    const tab: TabInfo = {
      id,
      label: preset.label,
      path: preset.path,
      url: `${FRONTEND_BASE}${preset.path}`,
      icon: preset.icon,
    }
    await window.api.tabCreate(tab)
    await window.api.tabSwitch(id)
    setTabs((prev) => [...prev, tab])
    setActiveTabId(id)
  }, [tabs])

  const createTabFromPath = useCallback(async (label: string, path: string, icon?: string) => {
    const normalizedPath = path.startsWith('/') ? path : '/' + path
    const existing = tabs.find((t) => t.path === normalizedPath)
    if (existing) {
      await window.api.tabSwitch(existing.id)
      setActiveTabId(existing.id)
      return
    }
    const id = `tab-${Date.now()}`
    const tab: TabInfo = {
      id,
      label: label || normalizedPath,
      path: normalizedPath,
      url: `${FRONTEND_BASE}${normalizedPath}`,
      icon: icon || 'Globe',
    }
    await window.api.tabCreate(tab)
    await window.api.tabSwitch(id)
    setTabs((prev) => [...prev, tab])
    setActiveTabId(id)
  }, [tabs])

  const closeTab = useCallback(async (id: string) => {
    await window.api.tabClose(id)
    setTabs((prev) => prev.filter((t) => t.id !== id))
    setTabErrors((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
    if (activeTabId === id) {
      // 关 active → 回 Agent (不自动切到其他 tab, 老板自己再点)
      await window.api.tabSwitch(null)
      setActiveTabId(null)
    }
  }, [activeTabId])

  const switchTab = useCallback(async (id: string | null) => {
    await window.api.tabSwitch(id)
    setActiveTabId(id)
  }, [])

  /** 切片 5: 让某个 tab 重新加载. 内部用 tabSetPath(同 path) 触发 BrowserView 重 load. */
  const reloadTab = useCallback(async (id: string) => {
    const tab = tabs.find((t) => t.id === id)
    if (!tab) return
    // 先清掉错误标记 (load_ok / load_failed 会再覆盖)
    setTabErrors((prev) => {
      if (!(id in prev)) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
    await window.api.tabSetPath(id, tab.path)
  }, [tabs])

  // 监听 main push 的 tab_navigated 同步 url (老板手动点链接时) +
  // 切片 5: tab_load_failed / tab_load_ok 同步 tabErrors
  useEffect(() => {
    const unsubscribe = window.api.onPush((event: RendererPushEvent) => {
      if (event.kind === 'tab_navigated') {
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== event.tab_id) return t
            // 从完整 url 抽 path
            let newPath = t.path
            try {
              const u = new URL(event.url)
              newPath = u.pathname + u.search + u.hash
            } catch { /* keep old */ }
            return { ...t, url: event.url, path: newPath }
          }),
        )
      } else if (event.kind === 'tab_load_failed') {
        setTabErrors((prev) => ({
          ...prev,
          [event.tab_id]: {
            url: event.url,
            errorCode: event.error_code,
            errorDescription: event.error_description,
          },
        }))
      } else if (event.kind === 'tab_load_ok') {
        setTabErrors((prev) => {
          if (!(event.tab_id in prev)) return prev
          const next = { ...prev }
          delete next[event.tab_id]
          return next
        })
      }
    })
    return unsubscribe
  }, [])

  const value: TabStoreValue = useMemo(() => ({
    tabs,
    activeTabId,
    isAgentActive: activeTabId === null,
    tabErrors,
    init,
    createTabFromPreset,
    createTabFromPath,
    closeTab,
    switchTab,
    reloadTab,
  }), [tabs, activeTabId, tabErrors, init, createTabFromPreset, createTabFromPath, closeTab, switchTab, reloadTab])

  return (
    <TabStoreContext.Provider value={value}>
      {children}
    </TabStoreContext.Provider>
  )
}

export function useTabStore(): TabStoreValue {
  const ctx = useContext(TabStoreContext)
  if (!ctx) throw new Error('useTabStore must be used within TabStoreProvider')
  return ctx
}
