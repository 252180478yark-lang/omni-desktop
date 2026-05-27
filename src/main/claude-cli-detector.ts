import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

export function isWindows(): boolean {
  return process.platform === 'win32'
}

export function getDefaultCandidates(): string[] {
  const home = os.homedir()
  if (isWindows()) {
    return [
      // native installer 装的位置 (老板就装这里)
      path.join(home, '.local', 'bin', 'claude.exe'),
      path.join(home, '.local', 'bin', 'claude.cmd'),
      // npm i -g 装的位置
      path.join(home, 'AppData', 'Roaming', 'npm', 'claude.cmd'),
      path.join(home, 'AppData', 'Roaming', 'npm', 'claude.exe'),
      path.join(home, '.npm-global', 'claude.cmd'),
      'C:\\Program Files\\nodejs\\claude.cmd',
      // 不带后缀让 shell 按 PATHEXT 解析 (兜底)
      'claude',
      'claude.cmd',
    ]
  }
  return [
    path.join(home, '.npm-global', 'bin', 'claude'),
    path.join(home, '.local', 'bin', 'claude'),
    '/usr/local/bin/claude',
    '/opt/homebrew/bin/claude',
    'claude',
  ]
}

export async function detectClaudeCli(extra: string[] = []): Promise<string | null> {
  const candidates = [...extra, ...getDefaultCandidates()]
  for (const candidate of candidates) {
    if (candidate.includes(path.sep) || candidate.includes('/')) {
      try {
        await fs.access(candidate)
        return candidate
      } catch {
        continue
      }
    } else {
      const ok = await trySpawnVersion(candidate)
      if (ok) return candidate
    }
  }
  return null
}

function trySpawnVersion(cmd: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const proc = spawn(cmd, ['--version'], {
        shell: isWindows(),
        stdio: 'ignore',
      })
      proc.on('exit', (code) => resolve(code === 0))
      proc.on('error', () => resolve(false))
      setTimeout(() => {
        proc.kill()
        resolve(false)
      }, 3000)
    } catch {
      resolve(false)
    }
  })
}
