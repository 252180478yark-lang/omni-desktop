import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import readline from 'node:readline'
import { createReadStream } from 'node:fs'
import type { ChatMessage, ChatAttachment } from '@shared/types'
import { extractAttachmentsFromContent } from './extract-attachments'
import { toRendererUrl } from './file-protocol'

/**
 * Claude Code 把项目目录 mangled 成扁平字符串。例：
 * E:\agent\omni -> E--agent-omni
 * /home/user -> -home-user
 *
 * 替换规则：所有路径分隔符 / 冒号 / 反斜杠 -> '-'
 */
export function encodeProjectDir(absPath: string): string {
  return absPath.replace(/[\\/:]/g, '-')
}

export function getSessionsDir(projectAbsPath: string = process.cwd()): string {
  return path.join(os.homedir(), '.claude', 'projects', encodeProjectDir(projectAbsPath))
}

interface ClaudeJsonlLine {
  type: 'user' | 'assistant' | 'system'
  message?: {
    id?: string
    role: 'user' | 'assistant'
    content: Array<
      | { type: 'text'; text: string }
      | { type: 'thinking'; thinking: string }
      | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
      | { type: 'tool_result'; tool_use_id: string; content: unknown; is_error?: boolean }
    >
    usage?: { input_tokens: number; output_tokens: number }
  }
  session_id?: string
  timestamp?: string
}

export async function readSessionHistory(jsonlPath: string): Promise<ChatMessage[]> {
  try {
    await fs.access(jsonlPath)
  } catch {
    return []
  }
  const messages: ChatMessage[] = []
  const rl = readline.createInterface({
    input: createReadStream(jsonlPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  })
  for await (const line of rl) {
    if (!line.trim()) continue
    let parsed: ClaudeJsonlLine
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    const msg = parsed.message
    if (!msg) continue
    const sessionId = parsed.session_id || ''
    const createdAt = parsed.timestamp || new Date().toISOString()
    for (const block of msg.content) {
      if (block.type === 'text') {
        messages.push({
          id: `${msg.id || crypto.randomUUID()}-${messages.length}`,
          session_id: sessionId,
          role: msg.role === 'user' ? 'user' : 'assistant',
          text: block.text,
          created_at: createdAt,
        })
      } else if (block.type === 'thinking') {
        // claude extended thinking — 老 session restore 时也得让推理过程能展开看
        messages.push({
          id: `${msg.id || crypto.randomUUID()}-thinking-${messages.length}`,
          session_id: sessionId,
          role: 'system',
          text: block.thinking,
          created_at: createdAt,
        })
      } else if (block.type === 'tool_use') {
        messages.push({
          id: `${block.id}-call`,
          session_id: sessionId,
          role: 'tool_call',
          tool_name: block.name,
          tool_args: block.input,
          tool_use_id: block.id,
          tool_status: 'completed',
          created_at: createdAt,
        })
      } else if (block.type === 'tool_result') {
        messages.push({
          id: `${block.tool_use_id}-result`,
          session_id: sessionId,
          role: 'tool_result',
          tool_use_id: block.tool_use_id,
          raw_result: block.content,
          is_error: block.is_error === true,
          attachments: extractAttachments(block.content),
          created_at: createdAt,
        })
      }
    }
  }
  // tool_result.is_error → 把配对 tool_call 翻成 'error' (历史重放; 流式侧走 mergeMessage)
  const errored = new Set(
    messages.filter((m) => m.role === 'tool_result' && m.is_error).map((m) => m.tool_use_id),
  )
  if (errored.size) {
    for (const m of messages) {
      if (m.role === 'tool_call' && m.tool_use_id && errored.has(m.tool_use_id)) {
        m.tool_status = 'error'
      }
    }
  }
  return messages
}

// 全量多模态·输出侧 (2026-06-08): 历史重放抽附件跟流式侧共用 extract-attachments.ts
// (单一实现禁漂移), 再把本地 url 改写成 omni-file:// 给 renderer 渲染.
function extractAttachments(content: unknown): ChatAttachment[] {
  const atts = extractAttachmentsFromContent(content)
  for (const a of atts) {
    if (a.url) a.url = toRendererUrl(a.url)
    if (a.thumbnail_url) a.thumbnail_url = toRendererUrl(a.thumbnail_url)
  }
  return atts
}
