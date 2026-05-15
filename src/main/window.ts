// src/main/window.ts
import { BrowserWindow, app } from 'electron'
import path from 'node:path'

const isDev = !app.isPackaged
const RENDERER_DEV_URL = 'http://localhost:5173'

let _quitting = false

export function setQuitting(v: boolean): void { _quitting = v }

export function createMainWindow(): BrowserWindow {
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

  win.on('close', (e) => {
    if (!_quitting) {
      e.preventDefault()
      win.hide()
    }
  })

  if (isDev) {
    win.loadURL(RENDERER_DEV_URL)
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    const indexPath = path.join(appRoot, 'dist-renderer', 'index.html')
    win.loadFile(indexPath)
    // 生产模式临时开 devtools 让老板看 renderer console 错，验证 OK 后下版删
    win.webContents.openDevTools({ mode: 'detach' })
  }

  return win
}
