// src/main/window.ts
import { BrowserWindow, app } from 'electron'
import path from 'node:path'
import {
  isAllowedDesktopNavigation,
  resolveDesktopRendererTarget,
  type DesktopRendererTarget,
} from './desktop-capabilities'

let _quitting = false

export function setQuitting(v: boolean): void { _quitting = v }

export function createMainWindow(
  target: DesktopRendererTarget = resolveDesktopRendererTarget({
    isPackaged: app.isPackaged,
    appRoot: app.getAppPath(),
  }),
): BrowserWindow {
  const appRoot = app.getAppPath()
  const preloadPath = path.join(appRoot, 'dist-preload', 'preload', 'preload.js')

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  win.once('ready-to-show', () => win.show())

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedDesktopNavigation(url, target)) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())

  win.on('close', (e) => {
    if (!_quitting) {
      e.preventDefault()
      win.hide()
    }
  })

  if ('url' in target) {
    win.loadURL(target.url)
  } else {
    win.loadFile(target.file)
  }
  if (process.env.OMNI_DEVTOOLS === '1') {
    win.webContents.openDevTools({ mode: 'detach' })
  }

  return win
}
