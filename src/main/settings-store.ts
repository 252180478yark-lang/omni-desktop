import Store = require('electron-store')
import type { AppSettings } from '@shared/types'

const defaults: AppSettings = {
  claudeCliPath: null,
  globalShortcut: 'CommandOrControl+Shift+Space',
  autoStart: false,
  theme: 'system',
  omniKeUrl: 'http://localhost:8002',
  omniPgUrl: 'postgresql://omni_user:omni_pass@localhost:5432/omni_vibe_db',
  omniRedisUrl: 'redis://:changeme_redis@localhost:6379/1',
  username: 'Boss',
}

let _store: Store<AppSettings> | null = null

export function getSettingsStore(): Store<AppSettings> {
  if (!_store) {
    _store = new Store<AppSettings>({
      defaults,
      name: 'settings',
    })
  }
  return _store
}

export function getSettings(): AppSettings {
  const store = getSettingsStore()
  return {
    claudeCliPath: store.get('claudeCliPath'),
    globalShortcut: store.get('globalShortcut'),
    autoStart: store.get('autoStart'),
    theme: store.get('theme'),
    omniKeUrl: store.get('omniKeUrl'),
    omniPgUrl: store.get('omniPgUrl'),
    omniRedisUrl: store.get('omniRedisUrl'),
    username: store.get('username'),
  }
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const store = getSettingsStore()
  for (const [k, v] of Object.entries(patch)) {
    store.set(k as keyof AppSettings, v as never)
  }
  return getSettings()
}
