// src/main/window.ts
import { BrowserWindow, app } from 'electron'
import path from 'node:path'

const isDev = !app.isPackaged
const RENDERER_DEV_URL = 'http://localhost:5173'

let _quitting = false

export function setQuitting(v: boolean): void { _quitting = v }

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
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
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  return win
}
