// src/main/browser-view-manager.ts
//
// BrowserView 整合 切片 1: 用 Electron 33 的 WebContentsView API
// 把 omni frontend (localhost:3000) 的 35 个页面以 tab 形式嵌进桌面端右侧.
//
// 设计:
// - 多 tab 共存, 每个 tab 是一个 WebContentsView
// - active tab 放在 setBounds() 给的位置, 其他 tab 设 0x0 (隐藏不销毁, 切回来不重载)
// - renderer 通过 IPC_TAB_SET_BOUNDS 推右侧占位区的 getBoundingClientRect()
// - 监听 webContents 的 did-navigate / did-navigate-in-page 推 tab_navigated event
//
// 注意: Electron 33 WebContentsView 是新 API (替代 deprecated BrowserView)
// - 用 win.contentView.addChildView(view) / removeChildView(view)
// - 旧的 setBrowserView/addBrowserView API 已 deprecated
import { BrowserWindow, WebContentsView } from 'electron'
import { IPC_PUSH_EVENT } from '@shared/ipc-channels'
import type { RendererPushEvent, TabInfo } from '@shared/types'

interface CreateTabOpts extends TabInfo {}

export class BrowserViewManager {
  private win: BrowserWindow
  private views: Map<string, WebContentsView> = new Map()
  private activeId: string | null = null
  // 默认 bounds (renderer init 完会 IPC_TAB_SET_BOUNDS 推真实值覆盖)
  private bounds = { x: 480, y: 36, width: 800, height: 600 }
  // 切片 5: 加载失败的 tab id 集合. WebContentsView 在 Electron 33 是 OS overlay
  // 画在 renderer 之上, 失败时 Chromium 默认错误页 (白底英文) 会盖住 renderer 的
  // 自定义 overlay; 所以把 failed tab 强制设 0×0 让 renderer 的 TabErrorOverlay
  // 可见. did-finish-load 触发时清掉这标记并恢复 bounds.
  private failedTabs: Set<string> = new Set()

  constructor(win: BrowserWindow) {
    this.win = win
  }

  /** 创建一个新 tab. id 已存在则 no-op. 创建后不自动 switch, 调用方决定. */
  createTab(opts: CreateTabOpts): void {
    if (this.views.has(opts.id)) return
    const view = new WebContentsView()
    view.webContents.loadURL(opts.url)
    // 创建时先放 0x0 (调用方需要再 switch). 避免闪现遮挡 active tab.
    view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
    this.win.contentView.addChildView(view)
    this.views.set(opts.id, view)

    // 推 navigation event 让 renderer 同步 url (老板手动点链接时 path 会变)
    const pushNav = (url: string) => {
      const ev: RendererPushEvent = { kind: 'tab_navigated', tab_id: opts.id, url }
      try { this.win.webContents.send(IPC_PUSH_EVENT, ev) } catch { /* swallow */ }
    }
    view.webContents.on('did-navigate', (_e, url) => pushNav(url))
    view.webContents.on('did-navigate-in-page', (_e, url) => pushNav(url))

    // 重新加载开始 (loadURL 调用) 时, 临时清掉 failed 标记 — 给重试机会
    view.webContents.on('did-start-loading', () => {
      if (this.failedTabs.has(opts.id)) {
        this.failedTabs.delete(opts.id)
        // 注: 即便先恢复 bounds, 如果 reload 又失败 did-fail-load 会再标
        if (this.activeId === opts.id) {
          view.setBounds(this.bounds)
        }
      }
    })

    // 切片 5: 加载失败 (frontend 未启动 / 网络错) 推 renderer 显错误页 overlay
    // 注意: 同一次 loadURL 失败可能会触发 N 次 did-fail-load (frame 各自一次); 我们
    // 只关心 top-level main frame, 用 isMainFrame 判断 (Electron 33 默认 4 个参数,
    // 5/6 在新版加了 isMainFrame / frameProcessId / frameRoutingId).
    view.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (isMainFrame === false) return  // sub-frame fail 忽略
      // -3 = ERR_ABORTED, 当 loadURL 被新 loadURL 抢走时也会触发; 不是真的"加载失败"
      if (errorCode === -3) return

      // 标记失败 + 强制 0×0 让 renderer overlay 可见 (Chromium 默认错误页会盖住)
      this.failedTabs.add(opts.id)
      view.setBounds({ x: 0, y: 0, width: 0, height: 0 })

      const ev: RendererPushEvent = {
        kind: 'tab_load_failed',
        tab_id: opts.id,
        url: validatedURL,
        error_code: errorCode,
        error_description: errorDescription,
      }
      try { this.win.webContents.send(IPC_PUSH_EVENT, ev) } catch { /* swallow */ }
    })
    view.webContents.on('did-finish-load', () => {
      // 加载成功 → 清失败标记 + 若是 active 还原 bounds
      const wasFailed = this.failedTabs.delete(opts.id)
      if (wasFailed && this.activeId === opts.id) {
        view.setBounds(this.bounds)
      }
      const ev: RendererPushEvent = { kind: 'tab_load_ok', tab_id: opts.id }
      try { this.win.webContents.send(IPC_PUSH_EVENT, ev) } catch { /* swallow */ }
    })
  }

  /** 关 tab. 销毁 webContents + 从 contentView 移除. 如果是 active 清掉 activeId. */
  closeTab(id: string): void {
    const view = this.views.get(id)
    if (!view) return
    try { this.win.contentView.removeChildView(view) } catch { /* swallow */ }
    try {
      // Electron 33: webContents.close() 让 GC 回收 (老 destroy() 已废)
      const wc = view.webContents as unknown as { close?: () => void; destroy?: () => void }
      if (typeof wc.close === 'function') wc.close()
      else if (typeof wc.destroy === 'function') wc.destroy()
    } catch { /* swallow */ }
    this.views.delete(id)
    this.failedTabs.delete(id)  // 切片 5: 清失败标记
    if (this.activeId === id) this.activeId = null
  }

  /**
   * 切换 active tab.
   * - id 不存在 → no-op
   * - id === null → 把所有 tab 设 0x0 (Agent 全宽场景)
   *
   * 切片 5: failed tab 即便是 active 也保持 0×0 (露 renderer 的 overlay).
   */
  switchTab(id: string | null): void {
    if (id !== null && !this.views.has(id)) return
    for (const [tid, view] of this.views) {
      if (tid === id && !this.failedTabs.has(tid)) {
        view.setBounds(this.bounds)
      } else {
        view.setBounds({ x: 0, y: 0, width: 0, height: 0 })
      }
    }
    this.activeId = id
  }

  /** 改某个 tab 的 url (用相对路径). 老板手动从 sidebar 点同 tab 时切页面用. */
  setTabPath(id: string, path: string): void {
    const view = this.views.get(id)
    if (!view) return
    const base = 'http://localhost:3000'
    view.webContents.loadURL(`${base}${path.startsWith('/') ? path : '/' + path}`)
  }

  /**
   * renderer 推占位区 rect 时更新 active view 位置. 没 active 不动.
   *
   * 切片 5: active tab 处于 failed 状态时, 跳过 setBounds — 保持 0×0 让 renderer
   * overlay 可见. 等 did-finish-load 才恢复 bounds.
   */
  setBounds(rect: { x: number; y: number; width: number; height: number }): void {
    this.bounds = rect
    if (this.activeId && !this.failedTabs.has(this.activeId)) {
      this.views.get(this.activeId)?.setBounds(rect)
    }
  }

  listTabs(): { tabs: { id: string; url: string }[]; activeId: string | null } {
    return {
      tabs: Array.from(this.views.entries()).map(([id, v]) => ({
        id,
        url: v.webContents.getURL(),
      })),
      activeId: this.activeId,
    }
  }

  getActiveId(): string | null {
    return this.activeId
  }
}

let _instance: BrowserViewManager | null = null

export function getBrowserViewManager(): BrowserViewManager | null {
  return _instance
}

export function initBrowserViewManager(win: BrowserWindow): void {
  _instance = new BrowserViewManager(win)
}
