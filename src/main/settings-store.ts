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
  orchPort: 7777,
  orchToken: null,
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
    orchPort: store.get('orchPort'),
    orchToken: store.get('orchToken'),
  }
}

/**
 * 第一次启动若 orchToken 为 null, 生成 32 字节 base64url 写盘.
 * main.ts startHttpServer 前调一次. 返回当前 token (新生成的或老的).
 */
export function ensureOrchToken(): string {
  const store = getSettingsStore()
  const existing = store.get('orchToken')
  if (existing) return existing
  // 用 require 避开 ESM 顶层 import 体积; main process 反正同步初始化
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const crypto = require('node:crypto') as typeof import('node:crypto')
  const token = crypto.randomBytes(32).toString('base64url')
  store.set('orchToken', token)
  return token
}

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const store = getSettingsStore()
  for (const [k, v] of Object.entries(patch)) {
    store.set(k as keyof AppSettings, v as never)
  }
  return getSettings()
}
