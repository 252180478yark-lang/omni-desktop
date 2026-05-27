import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export function getOmniMcpUrl(): string {
  const base = process.env.OMNI_KE_URL || 'http://localhost:8002'
  // 注意结尾斜杠: KE 的 FastMCP streamable-http 挂载在 /mcp/ (带斜杠), POST /mcp
  // 会返 307 Temporary Redirect to /mcp/. claude.exe 的 MCP HTTP client POST
  // 不 follow 307, silent fail — 表现为发消息后 claude 完全不调 omni tool.
  return `${base.replace(/\/$/, '')}/mcp/`
}

export interface McpConfig {
  mcpServers: Record<string, { type: 'http' | 'stdio'; url?: string; command?: string; args?: string[] }>
}

export function buildMcpConfig(): McpConfig {
  return {
    mcpServers: {
      omni: {
        type: 'http',
        url: getOmniMcpUrl(),
      },
    },
  }
}

/**
 * 写一份临时 mcp-config.json 到 ~/.claude/.tmp/，返回路径
 * 老板 spawn claude code 时通过 --mcp-config <path> 加载
 */
export async function writeTempMcpConfig(sessionId: string): Promise<string> {
  const dir = path.join(os.homedir(), '.claude', '.tmp')
  await fs.mkdir(dir, { recursive: true })
  const file = path.join(dir, `mcp-${sessionId}.json`)
  await fs.writeFile(file, JSON.stringify(buildMcpConfig(), null, 2), 'utf8')
  return file
}

export function getTempMcpConfigPath(sessionId: string): string {
  return path.join(os.homedir(), '.claude', '.tmp', `mcp-${sessionId}.json`)
}

// 同步版 ensure: spawn claude.exe 前调一次. **总是覆写** (不只 existsSync 跳), 因为:
// (1) 防 race 删除接得住
// (2) 防 url 改了但旧文件还在用错 url (如 /mcp → /mcp/ 那次升级)
// 内容 108 字节, 每次重写无成本.
import { writeFileSync, mkdirSync } from 'node:fs'
export function ensureTempMcpConfigSync(sessionId: string): string {
  const dir = path.join(os.homedir(), '.claude', '.tmp')
  const file = path.join(dir, `mcp-${sessionId}.json`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, JSON.stringify(buildMcpConfig(), null, 2), 'utf8')
  return file
}

export async function cleanupTempMcpConfig(sessionId: string): Promise<void> {
  const file = path.join(os.homedir(), '.claude', '.tmp', `mcp-${sessionId}.json`)
  await fs.unlink(file).catch(() => undefined)
}
