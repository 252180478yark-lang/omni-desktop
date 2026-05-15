import { app } from 'electron'
import { getSettings } from './settings-store'

export function applyAutostart(): void {
  const enabled = getSettings().autoStart
  app.setLoginItemSettings({
    openAtLogin: enabled,
    openAsHidden: true,
  })
}

export function isAutostartEnabled(): boolean {
  return app.getLoginItemSettings().openAtLogin
}
