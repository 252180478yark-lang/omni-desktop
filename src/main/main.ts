// src/main/main.ts
import { app, BrowserWindow } from 'electron'
import { createMainWindow, setQuitting } from './window'
import { registerIpcHandlers } from './ipc-handler'
import { startRedisSubscriber, stopRedisSubscriber } from './redis-subscriber'
import { endPgPool } from './pg-client'
import { createTray, destroyTray } from './tray'
import { registerGlobalShortcut, unregisterAllShortcuts } from './shortcut'
import { applyAutostart } from './autostart'
import { ensureOrchToken, getSettings } from './settings-store'
import { startHttpServer, stopHttpServer } from './http-server'
import { startResumeScheduler, stopResumeScheduler } from './resume-scheduler'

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

  app.whenReady().then(async () => {
    registerIpcHandlers()
    startRedisSubscriber()
    createMainWindow()
    createTray(() => BrowserWindow.getAllWindows()[0] || null)
    registerGlobalShortcut(() => BrowserWindow.getAllWindows()[0] || null)
    applyAutostart()

    // W7 切片 2: 起 HTTP/WS server 让手机/Mac 通过 cloudflared 远程调
    const token = ensureOrchToken()
    const port = getSettings().orchPort
    const handle = await startHttpServer(port, token)
    if (handle) {
      // eslint-disable-next-line no-console
      console.log(`[orch] http://0.0.0.0:${handle.port} (token in settings.orchToken)`)
    }

    // W7 切片 3: 60s 扫 orch.v_resumes_due 到点 spawn claude --resume
    startResumeScheduler()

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
    stopResumeScheduler()
    await stopHttpServer()
    await stopRedisSubscriber()
    await endPgPool()
  })
}
