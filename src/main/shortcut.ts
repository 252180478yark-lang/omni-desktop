import { globalShortcut, BrowserWindow } from 'electron'
import { getSettings } from './settings-store'

let _registered: string | null = null

export function registerGlobalShortcut(getMainWindow: () => BrowserWindow | null): void {
  const key = getSettings().globalShortcut
  if (_registered === key) return
  unregisterGlobalShortcut()
  try {
    const ok = globalShortcut.register(key, () => {
      const win = getMainWindow()
      if (!win) return
      if (win.isVisible() && win.isFocused()) {
        win.hide()
      } else {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    })
    if (ok) {
      _registered = key
      // eslint-disable-next-line no-console
      console.log('[shortcut] registered:', key)
    } else {
      // eslint-disable-next-line no-console
      console.warn('[shortcut] register failed (可能被占用):', key)
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[shortcut] error:', e)
  }
}

export function unregisterGlobalShortcut(): void {
  if (_registered) {
    globalShortcut.unregister(_registered)
    _registered = null
  }
}

export function unregisterAllShortcuts(): void {
  globalShortcut.unregisterAll()
  _registered = null
}
