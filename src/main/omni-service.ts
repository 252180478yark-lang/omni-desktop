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
