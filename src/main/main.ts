// src/main/main.ts
import { app, BrowserWindow, ipcMain, session } from 'electron'
import { createMainWindow, setQuitting } from './window'
import { registerIpcHandlers } from './ipc-handler'
import { startRedisSubscriber, stopRedisSubscriber } from './redis-subscriber'
import { endPgPool } from './pg-client'
import { createTray, destroyTray } from './tray'
import { registerGlobalShortcut, unregisterAllShortcuts } from './shortcut'
import { applyAutostart } from './autostart'
import { ensureOrchToken, getSettings, updateSettings } from './settings-store'
import { URL } from 'node:url'
import * as path from 'node:path'
import { startHttpServer, stopHttpServer } from './http-server'
import { startResumeScheduler, stopResumeScheduler } from './resume-scheduler'
import { initBrowserViewManager } from './browser-view-manager'
import { restoreTabs } from './tab-store'
import { detectClaudeCli } from './claude-cli-detector'
import { logClientEvent, attachFlushOnExit } from './client-logger'
import { registerOmniFileSchemePrivilege, registerOmniFileProtocol } from './file-protocol'
import { IPC_DESKTOP_CAPABILITIES } from '@shared/ipc-channels'
import {
  buildDesktopCapabilityManifest,
  isAllowedDesktopNavigation,
  resolveDesktopRendererTarget,
  type DesktopRendererTarget,
} from './desktop-capabilities'

// 全量多模态·渲染 (2026-06-08): 自定义 scheme 注册成 privileged 必须在 app ready
// 之前 (Electron 硬约束). handler 本体在 whenReady 里装.
registerOmniFileSchemePrivilege()

// === Bug 记忆库 phase A+ (2026-05-28): main process 全局错误捕获 ===
// 装在 require 模块加载阶段, 比 app.whenReady 还早, 这样启动崩也能落库.
// fire-and-forget logClientEvent (内部 buffer + 5s/20 条 flush), 不抛错.
process.on('uncaughtException', (err: Error) => {
  // eslint-disable-next-line no-console
  console.error('[uncaughtException]', err)
  logClientEvent({
    client: 'desktop',
    event_type: 'electron_error',
    severity: 'critical',
    channel: 'uncaughtException',
    result: { error: err?.message },
    stack_trace: err?.stack,
  })
})
process.on('unhandledRejection', (reason: unknown) => {
  const msg = reason instanceof Error ? reason.message : String(reason)
  const stack = reason instanceof Error ? reason.stack : undefined
  // eslint-disable-next-line no-console
  console.error('[unhandledRejection]', reason)
  logClientEvent({
    client: 'desktop',
    event_type: 'electron_error',
    severity: 'error',
    channel: 'unhandledRejection',
    result: { reason: msg },
    stack_trace: stack,
  })
})
attachFlushOnExit()

// dev 模式用独立 userData 目录, 避免跟装好的 release 抢单实例 lock 互掐.
// app.isPackaged === false 时挪去 omni-desktop-dev/ 子目录, settings.json / Cache /
// SingletonLock 全部独立, 老板装的 omni release 可继续跑.
if (!app.isPackaged) {
  const devUserData = path.join(app.getPath('userData') + '-dev')
  app.setPath('userData', devUserData)
}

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
    const rendererTarget = resolveDesktopRendererTarget({
      isPackaged: app.isPackaged,
      appRoot: app.getAppPath(),
    })
    const capabilityManifest = buildDesktopCapabilityManifest({
      appVersion: app.getVersion(),
      target: rendererTarget,
    })
    // Bug 记忆库 phase A+: 启动事件 (版本 + 平台, 方便反查"启动后 X 秒挂的")
    logClientEvent({
      client: 'desktop',
      event_type: 'startup',
      severity: 'info',
      channel: 'app_ready',
      payload: {
        version: app.getVersion(),
        platform: process.platform,
        packaged: app.isPackaged,
      },
    })

    // 麦克风授权: 语音输入(getUserMedia)需要 — Electron 默认拒 media 权限, 显式放行麦克风。
    // 老板自己的本地 app, 只放行 media/audioCapture(麦克风), 不放行摄像头外其他敏感权限。
    try {
      session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
        callback(permission === 'media' && isAllowedDesktopNavigation(wc.getURL(), rendererTarget))
      })
      session.defaultSession.setPermissionCheckHandler((wc, permission) =>
        permission === 'media' && wc !== null && isAllowedDesktopNavigation(wc.getURL(), rendererTarget))
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[main] set mic permission handler failed:', (e as Error).message)
    }

    // === Settings migration: 旧版 0.1.0/0.1.1/0.1.2 默认 omniPgUrl 用错密码 'omni_pass' ===
    // 跟主仓库 .env 真实密码 'changeme_in_production' 不一致, pg-client 连不上 PG;
    // 老用户的 electron-store settings.json 已存了错密码, 必须代码自动改
    const currentPgUrl = getSettings().omniPgUrl
    if (currentPgUrl && currentPgUrl.includes(':omni_pass@')) {
      const fixed = currentPgUrl.replace(':omni_pass@', ':changeme_in_production@')
      updateSettings({ omniPgUrl: fixed })
      // eslint-disable-next-line no-console
      console.log('[settings] auto-migrated omniPgUrl: omni_pass → changeme_in_production')
    }

    // 解析 settings.omniPgUrl 写到 process.env, pg-client lazy init 时读
    try {
      const url = new URL(getSettings().omniPgUrl)
      process.env.PGHOST = url.hostname
      process.env.PGPORT = url.port || '5432'
      process.env.PGUSER = decodeURIComponent(url.username)
      process.env.PGPASSWORD = decodeURIComponent(url.password)
      process.env.PGDATABASE = url.pathname.replace(/^\//, '')
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[pg] failed to parse omniPgUrl, pg-client will fallback:', (e as Error).message)
    }

    // 第一时间 detect claude CLI 真实路径写到 process.env, claude-runner spawn 用这个;
    // settings.claudeCliPath 优先 (老板手填的), 没填就 detect (会扫 ~/.local/bin/claude.exe 等 7 个 candidate)
    const userClaudeCliPath = getSettings().claudeCliPath
    const extras = userClaudeCliPath ? [userClaudeCliPath] : []
    const detectedClaudeCli = await detectClaudeCli(extras)
    if (detectedClaudeCli) {
      process.env.CLAUDE_CLI_PATH = detectedClaudeCli
      // 顺手把 detect 到的路径写回 settings, SettingsPanel 显示自动 detect 状态
      if (!userClaudeCliPath) {
        updateSettings({ claudeCliPath: detectedClaudeCli })
      }
      // eslint-disable-next-line no-console
      console.log(`[claude] using CLI: ${detectedClaudeCli}`)
    } else {
      // eslint-disable-next-line no-console
      console.warn('[claude] CLI not detected — agent 对话 spawn 会失败, 老板去 Settings 手填路径')
    }

    // 全量多模态: 装 omni-file:// handler (白名单放行上传/产物目录给 renderer 内联渲染)
    registerOmniFileProtocol()

    registerIpcHandlers()
    ipcMain.handle(IPC_DESKTOP_CAPABILITIES, () => capabilityManifest)
    startRedisSubscriber()
    const configureWindow = (target: DesktopRendererTarget) => {
      const window = createMainWindow(target)
      if (target.mode === 'legacy') {
        // 旧业务 renderer 只在显式恢复 flag 下初始化它依赖的 WebContentsView tabs。
        initBrowserViewManager(window)
        restoreTabs()
      }
      return window
    }
    configureWindow(rendererTarget)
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
      if (BrowserWindow.getAllWindows().length === 0) configureWindow(rendererTarget)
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
