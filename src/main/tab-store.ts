// src/main/tab-store.ts
//
// BrowserView 整合 切片 1: tab 持久化
// settings-store 的 openTabs + activeTabId 字段在重启时 restore.
// 用 IPC 写时也调 persistTabs 同步 settings.
import { getSettings, updateSettings } from './settings-store'
import { getBrowserViewManager } from './browser-view-manager'
import type { TabInfo } from '@shared/types'

/**
 * app whenReady 后调一次. 把上次开的 tab 全部 createTab 并 switch 到 activeTabId.
 * BrowserViewManager 必须先 init.
 */
export function restoreTabs(): void {
  const settings = getSettings()
  const tabs = settings.openTabs || []
  const mgr = getBrowserViewManager()
  if (!mgr) return
  for (const tab of tabs) {
    mgr.createTab(tab)
  }
  if (settings.activeTabId && tabs.some((t) => t.id === settings.activeTabId)) {
    mgr.switchTab(settings.activeTabId)
  }
  // 不是 active 也不强切; renderer 自己根据 settings 决定要不要切到 agent 还是 tab.
}

/** 写盘 tab 列表 + active id. tab IPC handler 内部状态改完调一次. */
export function persistTabs(tabs: TabInfo[], activeTabId: string | null): void {
  updateSettings({ openTabs: tabs, activeTabId })
}
