// src/main/omni-service.ts
// 起停 omni 后端 + frontend dev server, 通过 spawn 桌面的两个 .bat (老板 SoT).
//
// "启动 omni.bat": docker compose -d (KE/hub/pg/redis/scout/ad-review) + cd frontend && npm run dev
// "关闭 omni.bat": kill node on :3000 + docker compose stop
//
// 设计:
// - shell: true 让 cmd.exe 跑 .bat (.bat 不能直接 spawn);
// - detached: true + unref() 让 omni-desktop 退出后 bat 还活
// - windowsHide: false 显示窗口 (老板能看 docker logs + npm dev hot reload 进度)
// - 状态检测: KE /api/v1/notify/health (W6 加的) + http://localhost:3000 是否 LISTEN

import { spawn } from 'node:child_process'
import { getSettings } from './settings-store'
import type { PlatformAuthStatusResult } from '@shared/types'

export type OmniServiceStatus = {
  backend: 'up' | 'down' | 'unknown'
  frontend: 'up' | 'down' | 'unknown'
  backendDetail?: string
  frontendDetail?: string
}

const STATUS_TIMEOUT_MS = 2000

async function probeUrl(url: string): Promise<boolean> {
  try {
    const ctrl = new AbortController()
    const tid = setTimeout(() => ctrl.abort(), STATUS_TIMEOUT_MS)
    const r = await fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(tid))
    return r.status < 500
  } catch {
    return false
  }
}

export async function omniStatus(): Promise<OmniServiceStatus> {
  const settings = getSettings()
  const backendUp = await probeUrl(`${settings.omniKeUrl}/api/v1/notify/health`)
  const frontendUp = await probeUrl('http://localhost:3000')
  return {
    backend: backendUp ? 'up' : 'down',
    frontend: frontendUp ? 'up' : 'down',
    backendDetail: backendUp ? `${settings.omniKeUrl} 通` : `${settings.omniKeUrl}/api/v1/notify/health 不通`,
    frontendDetail: frontendUp ? 'localhost:3000 通' : 'localhost:3000 未启动',
  }
}

function spawnBatDetached(script: string): { ok: true } | { ok: false; error: string } {
  try {
    const proc = spawn(script, [], {
      shell: true,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    proc.on('error', (err) => {
      // eslint-disable-next-line no-console
      console.error('[omni-service] spawn error:', (err as Error).message)
    })
    proc.unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

export function omniStart(): { ok: boolean; script: string; error?: string } {
  const script = getSettings().omniStartScript
  const r = spawnBatDetached(script)
  return r.ok ? { ok: true, script } : { ok: false, script, error: r.error }
}

export function omniStop(): { ok: boolean; script: string; error?: string } {
  const script = getSettings().omniStopScript
  const r = spawnBatDetached(script)
  return r.ok ? { ok: true, script } : { ok: false, script, error: r.error }
}

// === 平台登录 (2026-06-03) ===
//
// 老板在桌面「平台登录」面板点登录 → 从宿主 (Electron main) spawn 登录脚本,
// 弹可见 Chromium 给老板扫码 (罗盘/抖店扫完点选店铺). 必须从宿主开: Docker
// 容器没显示器弹不出浏览器. 脚本检测到登录态自动存 sessions/<平台>/storage_state.json
// (bind-mount 进 scout 容器, 登完即用, 不用重启容器).
//
// 仿 spawnBatDetached: detached + unref 不阻塞 (登录最多 5 分钟). 路径写死成
// omni 项目里的登录脚本. windowsHide:false 让浏览器窗口可见.

// 登录脚本绝对路径 (omni 项目 scout-agent 下, 跟 omni-desktop 是两个 repo).
const PLATFORM_LOGIN_SCRIPT = 'E:/agent/omni/services/scout-agent/_login_platform.py'

// scout-agent cookie 状态查询 (auth-status 返三平台 has_cookies).
const SCOUT_AUTH_STATUS_URL = 'http://localhost:8009/api/v1/scout/fetch/auth-status'

export function spawnPlatformLogin(platform: string): { ok: boolean; error?: string } {
  try {
    const proc = spawn('python', [PLATFORM_LOGIN_SCRIPT, platform], {
      shell: true,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    proc.on('error', (err) => {
      // eslint-disable-next-line no-console
      console.error('[omni-service] platform-login spawn error:', (err as Error).message)
    })
    proc.unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

export async function platformAuthStatus(): Promise<PlatformAuthStatusResult> {
  try {
    const ctrl = new AbortController()
    const tid = setTimeout(() => ctrl.abort(), STATUS_TIMEOUT_MS)
    const r = await fetch(SCOUT_AUTH_STATUS_URL, { signal: ctrl.signal }).finally(() => clearTimeout(tid))
    if (!r.ok) {
      return { ok: false, error: `http_${r.status}` }
    }
    const status = (await r.json()) as Record<string, { has_cookies: boolean }>
    return { ok: true, status }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}
