// src/main/ipc-handler.ts
import { ipcMain, BrowserWindow, dialog } from 'electron'
import crypto from 'node:crypto'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import {
  IPC_LIST_SESSIONS,
  IPC_CREATE_SESSION,
  IPC_GET_SESSION,
  IPC_DELETE_SESSION,
  IPC_UPDATE_SESSION,
  IPC_OPEN_SESSION,
  IPC_SEND_PROMPT,
  IPC_CANCEL,
  IPC_DECIDE_GATE,
  IPC_UPLOAD_FILE,
  IPC_GET_SETTINGS,
  IPC_UPDATE_SETTINGS,
  IPC_DETECT_CLAUDE,
  IPC_PICK_DIRECTORY,
  IPC_OMNI_START,
  IPC_OMNI_STOP,
  IPC_OMNI_STATUS,
  IPC_PUSH_EVENT,
  IPC_TAB_CREATE,
  IPC_TAB_CLOSE,
  IPC_TAB_SWITCH,
  IPC_TAB_LIST,
  IPC_TAB_SET_PATH,
  IPC_TAB_SET_BOUNDS,
} from '@shared/ipc-channels'
import type {
  IpcListSessionsArg, IpcCreateSessionArg, IpcGetSessionArg, IpcDeleteSessionArg,
  IpcUpdateSessionArg, IpcOpenSessionArg, IpcSendPromptArg, IpcCancelArg,
  IpcDecideGateArg, IpcUploadFileArg,
  IpcTabCreateArg, IpcTabCloseArg, IpcTabSwitchArg, IpcTabSetPathArg, IpcTabSetBoundsArg,
  SessionState, ChatMessage, ChatAttachment, ClaudeStreamChunk,
  RendererPushEvent, AppSettings, TabInfo,
} from '@shared/types'
import { getPgPool } from './pg-client'
import { writeTempMcpConfig } from './mcp-config'
import { readSessionHistory, encodeProjectDir } from './history-reader'
import { getSessionManager } from './session-manager'
import { onHumanGateNew } from './redis-subscriber'
import { getSettings, updateSettings } from './settings-store'
import { detectClaudeCli } from './claude-cli-detector'
import { applyAutostart } from './autostart'
import { registerGlobalShortcut } from './shortcut'
import { omniStart, omniStop, omniStatus } from './omni-service'
import { getBrowserViewManager } from './browser-view-manager'
import { persistTabs } from './tab-store'
import type { ClaudeRunner, UsageLimitInfo } from './claude-runner'

type PushSubscriber = (event: RendererPushEvent) => void
const _externalSubscribers = new Set<PushSubscriber>()

/**
 * W7 切片 2: 让 http-server.ts (远程手机/Mac) 也能收到跟 BrowserWindow 一样
 * 的 push event (chunk/task_done/error/human_gate_new). 返回 unsubscribe.
 */
export function subscribePush(cb: PushSubscriber): () => void {
  _externalSubscribers.add(cb)
  return () => _externalSubscribers.delete(cb)
}

function broadcastEvent(event: RendererPushEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      win.webContents.send(IPC_PUSH_EVENT, event)
    } catch { /* swallow */ }
  }
  for (const sub of _externalSubscribers) {
    try { sub(event) } catch { /* swallow */ }
  }
}

/**
 * W7 切片 2 抽出: claude runner 流式输出统一广播到所有订阅者
 * (BrowserWindow + http-server ws clients). IPC_SEND_PROMPT 和 future
 * http-server 的 POST /sessions/:id/prompt 共用.
 */
export function streamRunnerToAll(runner: ClaudeRunner, sessionId: string): void {
  runner.on('chunk', (chunk: ClaudeStreamChunk) => {
    const msgs = chunkToMessages(chunk)
    for (const m of msgs) {
      broadcastEvent({ kind: 'chunk', session_id: sessionId, message: m })
    }
    if (chunk.type === 'result') {
      const usage = chunk.message?.usage
      broadcastEvent({
        kind: 'task_done', session_id: sessionId,
        duration_ms: chunk.duration_ms || 0,
        total_cost_usd: chunk.total_cost_usd || 0,
        tokens: { input: usage?.input_tokens || 0, output: usage?.output_tokens || 0 },
      })
      updateSessionStats(sessionId, chunk).catch(() => undefined)
    }
  })
  runner.on('stderr', (data: string) => {
    // eslint-disable-next-line no-console
    console.error(`[claude-stderr ${sessionId}]`, data)
    // 转发 stderr 到 renderer DevTools console (packaged 应用看不到 main console);
    // 用 'error' kind 但 error 字段标 claude_stderr, renderer 可选择只 log 不显红 toast
    broadcastEvent({
      kind: 'error', session_id: sessionId, error: 'claude_stderr', detail: data.slice(0, 1000),
    })
  })
  // 首次拿到 claude CLI 真 session_id 时, 把 db 里 IPC_CREATE_SESSION 塞的 placeholder
  // 替换成真值. 不做的话 message_count > 0 之后 IPC_OPEN_SESSION 又会读到 placeholder,
  // --resume 一样找不到 jsonl 报 "No conversation found".
  runner.on('claude_session_id_resolved', (claudeSessionId: string) => {
    getPgPool().query(
      `UPDATE mcp.agent_sessions
          SET claude_session_id = $1, updated_at = NOW()
        WHERE id = $2`,
      [claudeSessionId, sessionId],
    ).catch((err) => {
      // eslint-disable-next-line no-console
      console.error(`[claude_session_id_resolved ${sessionId}] db update failed:`, (err as Error).message)
    })
  })
  runner.on('error', (err: Error) => {
    broadcastEvent({
      kind: 'error', session_id: sessionId, error: 'runner_error', detail: err.message,
    })
  })
  // W7 切片 3: 撞 usage limit 时落库 + 广播 (老板手机弹"定时续跑"按钮)
  runner.on('usage_limit', (info: UsageLimitInfo) => {
    const mgr = getSessionManager()
    const sess = mgr.get(sessionId)
    const claudeSessionId = sess?.claudeSessionId
    if (!claudeSessionId) {
      // 罕见: usage_limit 出现在 claude 输出第一句 system message 之前 (没拿到 cli session uuid)
      // eslint-disable-next-line no-console
      console.warn(`[usage_limit ${sessionId}] no claudeSessionId yet, skip insert`)
      return
    }
    getPgPool().query(
      `INSERT INTO orch.paused_sessions (session_id, claude_session_id, retry_at_hint, stderr_excerpt)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [sessionId, claudeSessionId, info.retry_at_hint, info.excerpt],
    )
      .then((r) => {
        const pausedId = r.rows[0]?.id as string
        broadcastEvent({
          kind: 'usage_limit',
          session_id: sessionId,
          retry_at_hint: info.retry_at_hint,
          paused_session_id: pausedId,
        })
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error(`[usage_limit ${sessionId}] paused_sessions insert failed:`, (err as Error).message)
      })
  })
}

function chunkToMessages(chunk: ClaudeStreamChunk): ChatMessage[] {
  const out: ChatMessage[] = []
  const sessionId = chunk.session_id || ''
  const createdAt = new Date().toISOString()
  if (chunk.type === 'assistant' && chunk.message) {
    for (const block of chunk.message.content) {
      if (block.type === 'text') {
        out.push({
          id: `${chunk.message.id}-text-${out.length}`,
          session_id: sessionId,
          role: 'assistant',
          text: block.text,
          created_at: createdAt,
        })
      } else if (block.type === 'tool_use') {
        out.push({
          id: `${block.id}-call`,
          session_id: sessionId,
          role: 'tool_call',
          tool_name: block.name,
          tool_args: block.input,
          tool_use_id: block.id,
          tool_status: 'pending',
          created_at: createdAt,
        })
      }
    }
  } else if (chunk.type === 'user' && chunk.message) {
    for (const block of chunk.message.content) {
      if (block.type === 'tool_result') {
        out.push({
          id: `${block.tool_use_id}-result`,
          session_id: sessionId,
          role: 'tool_result',
          tool_use_id: block.tool_use_id,
          raw_result: block.content,
          attachments: extractAttachmentsFromResult(block.content),
          created_at: createdAt,
        })
      }
    }
  }
  return out
}

function extractAttachmentsFromResult(content: unknown): ChatAttachment[] {
  if (typeof content !== 'string') return []
  let parsed: unknown
  try { parsed = JSON.parse(content) } catch { return [] }
  if (typeof parsed !== 'object' || parsed === null) return []
  const obj = parsed as Record<string, unknown>
  const out: ChatAttachment[] = []
  const handleUrls = (val: unknown, type: 'image' | 'video') => {
    if (typeof val === 'string') out.push({ type, url: val })
    else if (Array.isArray(val)) {
      for (const v of val) {
        if (typeof v === 'string') out.push({ type, url: v })
        else if (typeof v === 'object' && v !== null && 'url' in v) {
          const u = (v as { url: unknown }).url
          if (typeof u === 'string') out.push({ type, url: u })
        }
      }
    }
  }
  if ('image_url' in obj) handleUrls(obj.image_url, 'image')
  if ('image_urls' in obj) handleUrls(obj.image_urls, 'image')
  if ('video_url' in obj) handleUrls(obj.video_url, 'video')
  if ('video_urls' in obj) handleUrls(obj.video_urls, 'video')
  if ('markdown' in obj && typeof obj.markdown === 'string') {
    out.push({ type: 'markdown', markdown: obj.markdown })
  }
  if ('script_md' in obj && typeof obj.script_md === 'string') {
    out.push({ type: 'markdown', markdown: obj.script_md })
  }
  return out
}

async function updateSessionStats(sessionId: string, chunk: ClaudeStreamChunk): Promise<void> {
  const usage = chunk.message?.usage
  const pool = getPgPool()
  await pool.query(
    `UPDATE mcp.agent_sessions
        SET tokens_input_total = tokens_input_total + $1,
            tokens_output_total = tokens_output_total + $2,
            message_count = message_count + COALESCE($3, 0),
            updated_at = NOW()
      WHERE id = $4`,
    [usage?.input_tokens || 0, usage?.output_tokens || 0, chunk.num_turns || 0, sessionId],
  )
}

export function registerIpcHandlers(): void {
  const pool = getPgPool()
  const mgr = getSessionManager()

  // Redis pub/sub → push to renderers
  onHumanGateNew((gate) => {
    broadcastEvent({
      kind: 'human_gate_new',
      session_id: '',
      gate,
    })
  })

  // sessions:list
  ipcMain.handle(IPC_LIST_SESSIONS, async (_e, _arg: IpcListSessionsArg) => {
    const r = await pool.query(
      `SELECT id, claude_session_id, title, sku_id, project_dir, last_message_preview, message_count, status, created_at, updated_at
         FROM mcp.agent_sessions
        WHERE status != 'deleted'
        ORDER BY updated_at DESC
        LIMIT 100`,
    )
    return r.rows
  })

  // sessions:create
  // project_dir 缺省时 fallback 用 settings.defaultProjectDir (默认 E:\agent\omni),
  // 让 claude code 调到 omni 的 .claude/skills/ 业务 skill. 这是老板设计的核心:
  // claude code 当大脑 + skills 当工具.
  ipcMain.handle(IPC_CREATE_SESSION, async (_e, arg: IpcCreateSessionArg) => {
    const claudeSessionId = crypto.randomUUID()
    const projectDir = arg.project_dir || getSettings().defaultProjectDir
    const r = await pool.query(
      `INSERT INTO mcp.agent_sessions (claude_session_id, title, sku_id, project_dir)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [claudeSessionId, arg.title || '新对话', arg.sku_id || null, projectDir],
    )
    return r.rows[0]
  })

  // sessions:get
  ipcMain.handle(IPC_GET_SESSION, async (_e, arg: IpcGetSessionArg) => {
    const r = await pool.query(`SELECT * FROM mcp.agent_sessions WHERE id = $1`, [arg.id])
    if (r.rowCount === 0) throw new Error('not_found')
    return r.rows[0]
  })

  // sessions:delete (soft)
  ipcMain.handle(IPC_DELETE_SESSION, async (_e, arg: IpcDeleteSessionArg) => {
    await pool.query(`UPDATE mcp.agent_sessions SET status = 'deleted', updated_at = NOW() WHERE id = $1`, [arg.id])
    return { success: true }
  })

  // sessions:update
  ipcMain.handle(IPC_UPDATE_SESSION, async (_e, arg: IpcUpdateSessionArg) => {
    const r = await pool.query(
      `UPDATE mcp.agent_sessions
          SET title = COALESCE($2, title),
              sku_id = COALESCE($3, sku_id),
              project_dir = COALESCE($4, project_dir),
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [arg.id, arg.title || null, arg.sku_id || null, arg.project_dir || null],
    )
    if (r.rowCount === 0) throw new Error('not_found')
    return r.rows[0]
  })

  // sessions:open
  ipcMain.handle(IPC_OPEN_SESSION, async (_e, arg: IpcOpenSessionArg) => {
    const r = await pool.query<{
      id: string; claude_session_id: string; title: string; sku_id: string | null
      project_dir: string | null
      status: string; created_at: Date; updated_at: Date; message_count: number; last_message_preview: string | null
    }>(
      `SELECT id, claude_session_id, title, sku_id, project_dir, status, created_at, updated_at, message_count, last_message_preview
         FROM mcp.agent_sessions WHERE id = $1`,
      [arg.id],
    )
    if (r.rowCount === 0) throw new Error('session_not_found')
    const row = r.rows[0]
    const mcpConfigPath = await writeTempMcpConfig(arg.id)
    const sess = mgr.open(arg.id, { mcpConfigPath, projectDir: row.project_dir })
    // 只在真正跑过对话 (message_count>0) 时回填 claude_session_id 给 spawn 走
    // --resume; 否则 db 里那个是 IPC_CREATE_SESSION 时塞的 placeholder UUID, jsonl 文件
    // 不存在, 传给 claude --resume 会立刻报 "No conversation found with session ID: ..."
    // 然后 claude 直接退出 (老板这边表现为发啥都没反应 + stderr 看到这行报错).
    // 拿到真 session_id 后会通过 'claude_session_id_resolved' 事件回写 db (见下方 spawn).
    if (row.message_count > 0 && row.claude_session_id) {
      sess.claudeSessionId = row.claude_session_id
    }
    // history jsonl 路径: 优先用 session 自己的 project_dir, 没有时回退老兼容逻辑
    const projectDir = row.project_dir || process.env.OMNI_PROJECT_DIR || process.cwd()
    const sessionsDir = path.join(os.homedir(), '.claude', 'projects', encodeProjectDir(projectDir))
    const jsonlPath = path.join(sessionsDir, `${row.claude_session_id}.jsonl`)
    const history = await readSessionHistory(jsonlPath)
    const session: SessionState = {
      id: row.id,
      claude_session_id: row.claude_session_id,
      title: row.title,
      sku_id: row.sku_id,
      project_dir: row.project_dir,
      last_message_preview: row.last_message_preview,
      message_count: row.message_count,
      status: row.status as 'active' | 'archived' | 'deleted',
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
    }
    return { session, history }
  })

  // chat:send_prompt
  ipcMain.handle(IPC_SEND_PROMPT, async (_e, arg: IpcSendPromptArg) => {
    if (!mgr.has(arg.session_id)) throw new Error('session_not_open')
    const runner = mgr.spawn(arg.session_id, arg.prompt)
    streamRunnerToAll(runner, arg.session_id)
    return { ok: true }
  })

  // chat:cancel
  ipcMain.handle(IPC_CANCEL, async (_e, arg: IpcCancelArg) => {
    const sess = mgr.get(arg.session_id)
    if (sess?.runner) sess.runner.cancel()
    return { ok: true }
  })

  // chat:decide_gate → 调 KE HTTP endpoint
  ipcMain.handle(IPC_DECIDE_GATE, async (_e, arg: IpcDecideGateArg) => {
    const base = getSettings().omniKeUrl
    const resp = await fetch(`${base}/api/v1/mcp/human-gates/${arg.short_id}/${arg.decision}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note: arg.note || '' }),
    })
    if (!resp.ok) {
      const text = await resp.text()
      throw new Error(`gate_decide_failed: ${text}`)
    }
    return { ok: true }
  })

  // chat:upload_file
  ipcMain.handle(IPC_UPLOAD_FILE, async (_e, arg: IpcUploadFileArg) => {
    const uploadBase = process.env.OMNI_UPLOAD_BASE || path.join(os.homedir(), '.omni-desktop', 'uploads')
    const dir = path.join(uploadBase, arg.session_id)
    await fs.mkdir(dir, { recursive: true })
    const ext = path.extname(arg.file.name) || '.bin'
    const uuid = crypto.randomUUID()
    const target = path.join(dir, `${uuid}${ext}`)
    await fs.writeFile(target, Buffer.from(arg.file.data))
    const url = `file://${target.replace(/\\/g, '/')}`
    return { url, filename: arg.file.name, size: arg.file.data.byteLength, mime: arg.file.type }
  })

  // settings:get / update
  ipcMain.handle(IPC_GET_SETTINGS, async () => getSettings())
  ipcMain.handle(IPC_UPDATE_SETTINGS, async (_e, patch: Partial<AppSettings>) => {
    const newSettings = updateSettings(patch)
    if ('autoStart' in patch) applyAutostart()
    if ('globalShortcut' in patch) {
      registerGlobalShortcut(() => BrowserWindow.getAllWindows()[0] || null)
    }
    return newSettings
  })

  // system:detect_claude
  ipcMain.handle(IPC_DETECT_CLAUDE, async () => {
    const extra = getSettings().claudeCliPath ? [getSettings().claudeCliPath!] : []
    return await detectClaudeCli(extra)
  })

  // system:pick_directory — 让 SettingsPanel 弹原生文件夹选择器选 defaultProjectDir
  ipcMain.handle(IPC_PICK_DIRECTORY, async (e, arg: { defaultPath?: string } = {}) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts: Electron.OpenDialogOptions = {
      properties: ['openDirectory'],
      defaultPath: arg.defaultPath,
    }
    const result = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // omni:start / stop / status — 走桌面"启动 omni.bat"/"关闭 omni.bat" (SoT)
  ipcMain.handle(IPC_OMNI_START, async () => omniStart())
  ipcMain.handle(IPC_OMNI_STOP, async () => omniStop())
  ipcMain.handle(IPC_OMNI_STATUS, async () => omniStatus())

  // === BrowserView 整合 切片 1: tab handlers ===
  //
  // 设计: renderer 是 SoT (tabStore 拥有 TabInfo 完整字段), main 只管 view 生命周期.
  // 每次写都同步 persistTabs 让 settings 跟得上. renderer 用 list 主动拉的话需要再
  // 自己附 label/icon (main 这边只存 url) — 但通常 renderer 写完不会 list, 仅启动 restore
  // 时才从 settings 拿.
  const _tabsState: Map<string, TabInfo> = new Map()
  let _activeTabId: string | null = null
  // 启动时把 settings 里的 tab 同步进内存 (BrowserViewManager 那边 restoreTabs 也会
  // 跑, 我们这里同步状态便于后续 persistTabs 重写时不丢字段)
  const initialSettings = getSettings()
  for (const t of initialSettings.openTabs || []) _tabsState.set(t.id, t)
  _activeTabId = initialSettings.activeTabId

  const persist = () => {
    persistTabs(Array.from(_tabsState.values()), _activeTabId)
  }

  ipcMain.handle(IPC_TAB_CREATE, async (_e, arg: IpcTabCreateArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.createTab(arg)
    _tabsState.set(arg.id, arg)
    persist()
    return { ok: true }
  })

  ipcMain.handle(IPC_TAB_CLOSE, async (_e, arg: IpcTabCloseArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.closeTab(arg.id)
    _tabsState.delete(arg.id)
    if (_activeTabId === arg.id) _activeTabId = null
    persist()
    return { ok: true }
  })

  ipcMain.handle(IPC_TAB_SWITCH, async (_e, arg: IpcTabSwitchArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.switchTab(arg.id)
    _activeTabId = arg.id
    persist()
    return { ok: true }
  })

  ipcMain.handle(IPC_TAB_LIST, async () => {
    const mgr = getBrowserViewManager()
    if (!mgr) return { tabs: [], activeId: null }
    return mgr.listTabs()
  })

  ipcMain.handle(IPC_TAB_SET_PATH, async (_e, arg: IpcTabSetPathArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.setTabPath(arg.id, arg.path)
    // url 跟 path 同步进 _tabsState (renderer 也会收到 tab_navigated 但这里也存一份)
    const tab = _tabsState.get(arg.id)
    if (tab) {
      const base = 'http://localhost:3000'
      const fullUrl = `${base}${arg.path.startsWith('/') ? arg.path : '/' + arg.path}`
      _tabsState.set(arg.id, { ...tab, path: arg.path, url: fullUrl })
      persist()
    }
    return { ok: true }
  })

  ipcMain.handle(IPC_TAB_SET_BOUNDS, async (_e, arg: IpcTabSetBoundsArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) return { ok: true }  // 还没 init 时静默 (renderer 可能比 main 先 mount)
    mgr.setBounds(arg)
    return { ok: true }
  })
}
