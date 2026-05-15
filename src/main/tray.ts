import { Tray, Menu, app, BrowserWindow, nativeImage } from 'electron'
import path from 'node:path'

let _tray: Tray | null = null

export function createTray(getMainWindow: () => BrowserWindow | null): void {
  if (_tray) return
  const iconPath = path.join(__dirname, '../../build/icon.ico')
  const icon = nativeImage.createFromPath(iconPath)
  _tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  _tray.setToolTip('omni desktop')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示窗口',
      click: () => {
        const win = getMainWindow()
        if (win) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        }
      },
    },
    { type: 'separator' },
    { label: '退出', click: () => { app.quit() } },
  ])
  _tray.setContextMenu(contextMenu)
  _tray.on('click', () => {
    const win = getMainWindow()
    if (win) {
      if (win.isVisible()) win.hide()
      else { win.show(); win.focus() }
    }
  })
}

export function destroyTray(): void {
  if (_tray) {
    _tray.destroy()
    _tray = null
  }
}
