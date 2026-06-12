import Store = require('electron-store')
import type { AppSettings } from '@shared/types'

const defaults: AppSettings = {
  claudeCliPath: null,
  globalShortcut: 'CommandOrControl+Shift+Space',
  autoStart: false,
  theme: 'system',
  omniKeUrl: 'http://localhost:8002',
  // 跟 omni 主仓库 .env 的 POSTGRES_PASSWORD / REDIS_PASSWORD 默认值保持一致
  omniPgUrl: 'postgresql://omni_user:changeme_in_production@localhost:5432/omni_vibe_db',
  omniRedisUrl: 'redis://:changeme_redis@localhost:6379/1',
  username: 'Boss',
  orchPort: 7777,
  orchToken: null,
  // claude code 必须在 omni 项目目录跑才能拿到 .claude/skills/ 下 11 个业务 skill
  defaultProjectDir: 'E:\\agent\\omni',
  // 思考预算: 默认 0(关)。实测 Opus 4.8 headless 返回的 thinking 是加密的(明文为空只 signature),
  // 客户端看不到思维链原文 → 开了也白花 token。想让模型多想提质量(看不到过程)可设 >0。映射 MAX_THINKING_TOKENS。
  thinkingBudgetTokens: 0,
  // 主大脑模型/effort: null = 默认 (跟随订阅); spawn 时传 --model / --effort
  claudeModel: null,
  claudeEffort: null,
  // 桌面两个 .bat 是 SoT, 不在 desktop 仓库重写
  omniStartScript: 'C:\\Users\\Administrator\\Desktop\\启动 omni.bat',
  omniStopScript: 'C:\\Users\\Administrator\\Desktop\\关闭 omni.bat',
  // BrowserView 整合 切片 1: 默认空 → UI 等同于改造前 (agent 全宽)
  openTabs: [],
  activeTabId: null,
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
    defaultProjectDir: store.get('defaultProjectDir'),
    thinkingBudgetTokens: store.get('thinkingBudgetTokens'),
    claudeModel: store.get('claudeModel'),
    claudeEffort: store.get('claudeEffort'),
    omniStartScript: store.get('omniStartScript'),
    omniStopScript: store.get('omniStopScript'),
    openTabs: store.get('openTabs'),
    activeTabId: store.get('activeTabId'),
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
