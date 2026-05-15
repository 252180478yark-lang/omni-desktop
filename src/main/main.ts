// src/main/main.ts
import { app, BrowserWindow } from 'electron'
import { createMainWindow, setQuitting } from './window'
import { registerIpcHandlers } from './ipc-handler'
import { startRedisSubscriber, stopRedisSubscriber } from './redis-subscriber'
import { endPgPool } from './pg-client'
import { createTray, destroyTray } from './tray'
import { registerGlobalShortcut, unregisterAllShortcuts } from './shortcut'
import { applyAutostart } from './autostart'

// 单实例 lock
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const wins = BrowserWindow.getAllWindows()
    if (wins.length > 0) {
      const win = wins[0]
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    registerIpcHandlers()
    startRedisSubscriber()
    createMainWindow()
    createTray(() => BrowserWindow.getAllWindows()[0] || null)
    registerGlobalShortcut(() => BrowserWindow.getAllWindows()[0] || null)
    applyAutostart()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  // 关窗口不退出（让 tray 常驻）
  app.on('window-all-closed', () => {
    // 不做任何事，让 tray 保持
  })

  app.on('before-quit', async () => {
    setQuitting(true)
    destroyTray()
    unregisterAllShortcuts()
    await stopRedisSubscriber()
    await endPgPool()
  })
}
