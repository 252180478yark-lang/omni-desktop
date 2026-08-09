// src/main/ipc-handler.ts
import { ipcMain, BrowserWindow, dialog, net } from 'electron'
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
  IPC_TRANSCRIBE_AUDIO,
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
  IPC_RATE_MESSAGE,
  IPC_RATE_TOOL_CALL,
  IPC_TOOL_CATALOG,
  IPC_TOOL_EXEC,
  IPC_TOOL_MODELS_GET,
  IPC_TOOL_MODELS_PUT,
  IPC_TOOL_MODELS_DELETE,
  IPC_REPORT_BUG,
  IPC_LIST_BUGS,
  IPC_UPDATE_BUG,
  IPC_ANALYTICS_GLOBAL_HEALTH,
  IPC_ANALYTICS_ANOMALIES,
  IPC_ANALYTICS_DRILLDOWN,
  IPC_ANALYTICS_PROPOSALS,
  IPC_ANALYTICS_MARK_HANDLED,
  IPC_ANALYTICS_MARK_EXPECTED,
  IPC_ANALYTICS_RESOLVE_PROPOSAL,
  IPC_ANALYTICS_EXPLAIN_ANOMALY,
  IPC_ANALYTICS_DIMENSIONS,
  IPC_ANALYTICS_KPI_SNAPSHOT,
  IPC_ANALYTICS_METRIC_SERIES,
  IPC_ANALYTICS_DRILLDOWN_DEEP,
  IPC_ANALYTICS_FUNNEL,
  IPC_ANALYTICS_RANK,
  IPC_ANALYTICS_FIVE_A,
  IPC_ANALYTICS_ASSET_PERF,
  IPC_ANALYTICS_AI_ANALYSIS,
  IPC_ANALYTICS_NL_QUERY,
  IPC_ANALYTICS_DIM,
  IPC_ANALYTICS_CONTENT_PRODUCTION,
  IPC_ANALYTICS_ECON_OVERVIEW,
  IPC_ANALYTICS_ECON_BARCODES,
  IPC_ANALYTICS_ECON_CHANNEL_COMPARE,
  IPC_ANALYTICS_ECON_COMPOSITION,
  IPC_ANALYTICS_ECON_LOGISTICS_QUOTE,
  IPC_ANALYTICS_ECON_LOGISTICS_PROVINCES,
  IPC_ANALYTICS_ECON_PROFIT_RANK,
  IPC_ANALYTICS_INGEST_NOW,
  IPC_PLATFORM_LOGIN,
  IPC_PLATFORM_AUTH_STATUS,
  IPC_MEDIA_DOWNLOAD,
} from '@shared/ipc-channels'
import type {
  IpcListSessionsArg, IpcCreateSessionArg, IpcGetSessionArg, IpcDeleteSessionArg,
  IpcUpdateSessionArg, IpcOpenSessionArg, IpcSendPromptArg, IpcCancelArg,
  IpcDecideGateArg, IpcUploadFileArg,
  IpcTabCreateArg, IpcTabCloseArg, IpcTabSwitchArg, IpcTabSetPathArg, IpcTabSetBoundsArg,
  IpcRateMessageArg, IpcRateToolCallArg, RateResponse, IpcTranscribeAudioArg, TranscribeResponse,
  IpcExecToolArg, ToolCatalogResult,
  ToolModelsResult, IpcPutToolModelArg, ToolModelMutateResult,
  IpcReportBugArg, IpcListBugsArg, IpcUpdateBugArg,
  ReportBugResponse, ListBugsResponse, UpdateBugResponse,
  IpcAnalyticsGlobalHealthArg, IpcAnalyticsAnomaliesArg, IpcAnalyticsDrilldownArg,
  IpcAnalyticsProposalsArg, IpcAnalyticsMarkHandledArg, IpcAnalyticsMarkExpectedArg,
  IpcAnalyticsResolveProposalArg, IpcAnalyticsExplainAnomalyArg,
  AnalyticsGlobalHealthResult, AnalyticsAnomaliesResult, AnalyticsDrilldownResult,
  AnalyticsProposalsResult, AnalyticsMutateResult, AnalyticsExplainResult,
  AnalyticsDimensionsResult, AnalyticsKpiSnapshotResult, AnalyticsMetricSeriesArg,
  AnalyticsMetricSeriesResult, AnalyticsDrilldownDeepArg, AnalyticsDrilldownDeepResult,
  AnalyticsFunnelResult, AnalyticsRankArg, AnalyticsRankResult, AnalyticsFiveAResult,
  AnalyticsAssetPerfResult, AnalyticsAiAnalysisArg, AnalyticsAiAnalysisResult,
  AnalyticsContentProductionResult,
  AnalyticsNlQueryArg, AnalyticsNlQueryResult, AnalyticsQueryArg, AnalyticsDimArg, AiAnalysisSection,
  EconOverviewResult, EconBarcodesResult, EconChannelCompareArg, EconChannelCompareResult,
  EconCompositionArg, EconCompositionResult, EconLogisticsQuoteArg, EconLogisticsQuoteResult,
  EconLogisticsProvincesResult, EconProfitRankResult, AnalyticsIngestNowResult, AnalyticsRange,
  IpcPlatformLoginArg, PlatformLoginResult, PlatformAuthStatusResult,
  IpcMediaDownloadArg, MediaDownloadResult,
  SessionState, ChatMessage, ChatAttachment, ClaudeStreamChunk,
  RendererPushEvent, AppSettings, TabInfo,
} from '@shared/types'
import * as analytics from './analytics-queries'
import * as economics from './economics-queries'
import { extractAttachmentsFromContent } from './extract-attachments'
import { toRendererUrl, fileUrlToHostPath } from './file-protocol'
import { logClientEvent } from './client-logger'
import { getPgPool } from './pg-client'
import { writeTempMcpConfig } from './mcp-config'
import { readSessionHistory, encodeProjectDir } from './history-reader'
import { getSessionManager } from './session-manager'
import { onHumanGateNew } from './redis-subscriber'
import { getSettings, updateSettings } from './settings-store'
import { detectClaudeCli } from './claude-cli-detector'
import { applyAutostart } from './autostart'
import { registerGlobalShortcut } from './shortcut'
import { omniStart, omniStop, omniStatus, spawnPlatformLogin, platformAuthStatus } from './omni-service'
import { getBrowserViewManager } from './browser-view-manager'
import { persistTabs } from './tab-store'
import type { ClaudeRunner, UsageLimitInfo } from './claude-runner'

type PushSubscriber = (event: RendererPushEvent) => void
const _externalSubscribers = new Set<PushSubscriber>()

/**
 * Bug 记忆库 phase A+ (2026-05-28): 给每个 ipcMain.handle 套日志壳.
 *
 * 自动落 client_logs:
 * - 成功: severity='info', result=返回值
 * - 抛错: severity='error', stack_trace=err.stack, result={error: msg}, throw 不吞
 *
 * payload 取 args[0] (典型场景: ipcRenderer.invoke(channel, oneArg) — 跟 ipc-handler
 * 里所有 handler 的 (e, arg) 签名一致). args.length===0 时 payload 留 undefined.
 *
 * 不重日: KE 不可达自动丢, 不影响业务. duration_ms 给 latency 异常分析用.
 *
 * 用 any 是为了让 wrapHandler 能套各种 (e, arg: SpecificType) => Promise<R> 形签名;
 * runtime 行为正确, type 上 ipcMain.handle 的 listener arg 永远 unknown 不好窄化.
 * 返 ipcMain.handle 期望的 (e, ...any[]) => Promise<R> 形, 类型直接 cast.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function wrapHandler<R>(
  channel: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fn: (e: Electron.IpcMainInvokeEvent, ...args: any[]) => R | Promise<R>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): (e: Electron.IpcMainInvokeEvent, ...args: any[]) => Promise<R> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (event: Electron.IpcMainInvokeEvent, ...args: any[]): Promise<R> => {
    const t0 = Date.now()
    try {
      const result = await fn(event, ...args)
      logClientEvent({
        client: 'desktop',
        event_type: 'ipc_call',
        severity: 'info',
        channel,
        payload: args[0],
        result,
        duration_ms: Date.now() - t0,
      })
      return result
    } catch (e) {
      const err = e as Error
      logClientEvent({
        client: 'desktop',
        event_type: 'ipc_call',
        severity: 'error',
        channel,
        payload: args[0],
        result: { error: err?.message },
        stack_trace: err?.stack,
        duration_ms: Date.now() - t0,
      })
      throw e
    }
  }
}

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
    // 单个 chunk 解析失败**绝不能**让整条流死掉——否则该 chunk 之后的思考/工具调用/
    // 结果全都不再广播 → 客户端"思考过程完全不输出"(2026-06-09 实测踩坑)。
    let msgs: ChatMessage[] = []
    try {
      msgs = chunkToMessages(chunk)
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[streamRunnerToAll] chunkToMessages failed (跳过该 chunk, 流继续):', (e as Error)?.message)
      logClientEvent({
        client: 'desktop', event_type: 'stream_chunk_parse_error', severity: 'error',
        channel: 'stream', result: { error: (e as Error)?.message, chunk_type: (chunk as { type?: string })?.type },
      })
    }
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
      // L0-2 成本闸：会话成本回传 KE 落 mcp.monthly_spend（与 web ws-handler 对称，fire-and-forget）
      const costUsd = chunk.total_cost_usd || 0
      if (costUsd > 0) {
        fetch(`${getSettings().omniKeUrl}/api/v1/mcp/spend/record`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ total_cost_usd: costUsd, session_id: sessionId, client: 'desktop' }),
        }).catch((e) => console.warn('[spend record] failed:', (e as Error)?.message))
      }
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
  if (chunk.type === 'assistant' && chunk.message && Array.isArray(chunk.message.content)) {
    for (const block of chunk.message.content) {
      if (block.type === 'text') {
        out.push({
          id: `${chunk.message.id}-text-${out.length}`,
          session_id: sessionId,
          role: 'assistant',
          text: block.text,
          created_at: createdAt,
        })
      } else if (block.type === 'thinking') {
        // claude extended thinking — 不接住老板 UI 上一直停在 "Claude 思考中..."
        // pulse 像掉线; MessageStream 对 role='system' + text 渲染 ThinkingBlock
        // (淡灰斜体 + 折叠), 老板能展开看推理过程
        out.push({
          id: `${chunk.message.id}-thinking-${out.length}`,
          session_id: sessionId,
          role: 'system',
          text: block.thinking,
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
  } else if (chunk.type === 'user' && chunk.message && Array.isArray(chunk.message.content)) {
    for (const block of chunk.message.content) {
      if (block.type === 'tool_result') {
        out.push({
          id: `${block.tool_use_id}-result`,
          session_id: sessionId,
          role: 'tool_result',
          tool_use_id: block.tool_use_id,
          raw_result: block.content,
          is_error: block.is_error === true,
          attachments: extractAttachmentsFromResult(block.content),
          created_at: createdAt,
        })
      }
    }
  }
  return out
}

// 全量多模态·输出侧 (2026-06-08): 抽附件统一走 extract-attachments.ts (单一实现,
// 跟 history-reader 禁漂移), 再把 file:// / 裸路径 url 改写成 omni-file:// 让 renderer
// 内联渲染 (webSecurity 跨源拦截绕过). data:/http(s) 不动.
function extractAttachmentsFromResult(content: unknown): ChatAttachment[] {
  const atts = extractAttachmentsFromContent(content)
  for (const a of atts) {
    if (a.url) a.url = toRendererUrl(a.url)
    if (a.thumbnail_url) a.thumbnail_url = toRendererUrl(a.thumbnail_url)
  }
  return atts
}

/**
 * 全量多模态·输入侧: 把附件的宿主路径拼进 prompt 让 claude 用 Read 工具读.
 *
 * - 图片 → "图片①: <abs>" (claude Read 会可视化看到, 可喂 competitor_decompose
 *   local_images / 当出片 refs)
 * - 表格/文档/其他 → "表格①: <abs>" / "文件①: <abs>" (claude Read 成文本, 可喂
 *   diagnose_audience_pack 等)
 * - http(s)/data: url 的附件 → 直接把 url 给 claude (它能 WebFetch 或识别)
 *
 * 没附件时原样返回 prompt (纯文字聊天零改动 — 铁律: 纯加法保留现有行为).
 */
function buildPromptWithAttachments(prompt: string, attachments?: ChatAttachment[]): string {
  if (!attachments || attachments.length === 0) return prompt
  const imgLines: string[] = []
  const fileLines: string[] = []
  let imgN = 0
  let fileN = 0
  for (const a of attachments) {
    const raw = a.url || a.href || ''
    if (!raw) continue
    const hostPath = fileUrlToHostPath(raw)
    const ref = hostPath || raw  // 本地文件给绝对路径; 远程 url 原样给
    const name = a.label ? `（${a.label}）` : ''
    if (a.type === 'image') {
      imgN += 1
      imgLines.push(`- 图片${circled(imgN)}${name}: ${ref}`)
    } else {
      fileN += 1
      // table/link/其他都归"文件" (claude Read 成文本; CSV/xlsx/txt/json/pdf 等)
      const kind = a.type === 'table' ? '表格' : '文件'
      fileLines.push(`- ${kind}${circled(fileN)}${name}: ${ref}`)
    }
  }
  if (imgLines.length === 0 && fileLines.length === 0) return prompt
  const parts = [prompt.trim(), '', '[本轮附件 — 请用 Read 工具查看后再回答]']
  parts.push(...imgLines, ...fileLines)
  return parts.join('\n')
}

const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']
function circled(n: number): string {
  return n >= 1 && n <= CIRCLED.length ? CIRCLED[n - 1] : `(${n})`
}

/** media:download 取字节: omni-file:// 本地读 / data: 解码 / http(s) net.fetch. */
async function resolveMediaBytes(url: string, suggestedName?: string): Promise<{ buf: Buffer; defaultName: string }> {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  // data:URI
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',')
    const meta = url.slice(5, comma) // e.g. image/png;base64
    const isB64 = /;base64/i.test(meta)
    const payload = url.slice(comma + 1)
    const buf = isB64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8')
    const mimeExt = (meta.split(';')[0].split('/')[1] || 'bin').toLowerCase()
    return { buf, defaultName: suggestedName || `omni-${ts}.${mimeExt}` }
  }
  // 本地文件 (omni-file:// / file:// / 裸绝对路径)
  const hostPath = fileUrlToHostPath(url)
  if (hostPath) {
    const buf = await fs.readFile(hostPath)
    return { buf, defaultName: suggestedName || path.basename(hostPath) }
  }
  // http(s)
  if (url.startsWith('http://') || url.startsWith('https://')) {
    const resp = await net.fetch(url)
    if (!resp.ok) throw new Error(`http_${resp.status}`)
    const ab = await resp.arrayBuffer()
    const buf = Buffer.from(ab)
    const fromUrl = (() => {
      try { return path.basename(new URL(url).pathname) || '' } catch { return '' }
    })()
    return { buf, defaultName: suggestedName || fromUrl || `omni-${ts}.bin` }
  }
  throw new Error('unsupported_url')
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
  // Bug 记忆库 phase A+: 所有 ipcMain.handle 包 wrapHandler 自动落 client_logs
  ipcMain.handle(IPC_LIST_SESSIONS, wrapHandler(IPC_LIST_SESSIONS, async (_e, _arg: IpcListSessionsArg) => {
    const r = await pool.query(
      `SELECT id, claude_session_id, title, sku_id, project_dir, last_message_preview, message_count, status, created_at, updated_at
         FROM mcp.agent_sessions
        WHERE status != 'deleted'
        ORDER BY updated_at DESC
        LIMIT 100`,
    )
    return r.rows
  }))

  // sessions:create
  // project_dir 缺省时 fallback 用 settings.defaultProjectDir (默认 E:\agent\omni),
  // 让 claude code 调到 omni 的 .claude/skills/ 业务 skill. 这是老板设计的核心:
  // claude code 当大脑 + skills 当工具.
  ipcMain.handle(IPC_CREATE_SESSION, wrapHandler(IPC_CREATE_SESSION, async (_e, arg: IpcCreateSessionArg) => {
    const claudeSessionId = crypto.randomUUID()
    const projectDir = arg.project_dir || getSettings().defaultProjectDir
    const r = await pool.query(
      `INSERT INTO mcp.agent_sessions (claude_session_id, title, sku_id, project_dir)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [claudeSessionId, arg.title || '新对话', arg.sku_id || null, projectDir],
    )
    return r.rows[0]
  }))

  // sessions:get
  ipcMain.handle(IPC_GET_SESSION, wrapHandler(IPC_GET_SESSION, async (_e, arg: IpcGetSessionArg) => {
    const r = await pool.query(`SELECT * FROM mcp.agent_sessions WHERE id = $1`, [arg.id])
    if (r.rowCount === 0) throw new Error('not_found')
    return r.rows[0]
  }))

  // sessions:delete (soft)
  ipcMain.handle(IPC_DELETE_SESSION, wrapHandler(IPC_DELETE_SESSION, async (_e, arg: IpcDeleteSessionArg) => {
    await pool.query(`UPDATE mcp.agent_sessions SET status = 'deleted', updated_at = NOW() WHERE id = $1`, [arg.id])
    return { success: true }
  }))

  // sessions:update
  ipcMain.handle(IPC_UPDATE_SESSION, wrapHandler(IPC_UPDATE_SESSION, async (_e, arg: IpcUpdateSessionArg) => {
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
  }))

  // sessions:open
  ipcMain.handle(IPC_OPEN_SESSION, wrapHandler(IPC_OPEN_SESSION, async (_e, arg: IpcOpenSessionArg) => {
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
  }))

  // chat:send_prompt
  ipcMain.handle(IPC_SEND_PROMPT, wrapHandler(IPC_SEND_PROMPT, async (_e, arg: IpcSendPromptArg) => {
    // 典型场景: dev 重启 main / TTL 淘汰 / LRU 淘汰 → session 不在 manager 但
    // renderer 仍持有旧 session_id 发消息. 之前直接 throw 'session_not_open' 让
    // 老板看 error overlay 不好用. 改成自动从 DB lazy open 一次, just works.
    if (!mgr.has(arg.session_id)) {
      const r = await pool.query<{
        id: string; claude_session_id: string;
        project_dir: string | null; message_count: number;
      }>(
        `SELECT id, claude_session_id, project_dir, message_count
           FROM mcp.agent_sessions WHERE id = $1`,
        [arg.session_id],
      )
      if (r.rowCount === 0) throw new Error('session_not_found')
      const row = r.rows[0]
      const mcpConfigPath = await writeTempMcpConfig(arg.session_id)
      const sess = mgr.open(arg.session_id, { mcpConfigPath, projectDir: row.project_dir })
      if (row.message_count > 0 && row.claude_session_id) {
        sess.claudeSessionId = row.claude_session_id
      }
    }
    // 全量多模态·输入侧 (2026-06-08): 附件**不进 stdin** (stdin='ignore' 是故意的,
    // 别动), 而是把每个附件的**宿主绝对路径**追加进 prompt 文本, 让 claude 用自己的
    // Read 工具读 (claude 多模态: 图片 Read 可视化看到; CSV/文档 Read 成文本).
    // 文件本就落在宿主 ~/.omni-desktop/uploads/<sid>/, claude-runner 宿主侧跑够得着.
    const finalPrompt = buildPromptWithAttachments(arg.prompt, arg.attachments)
    const runner = await mgr.spawn(arg.session_id, finalPrompt)
    streamRunnerToAll(runner, arg.session_id)
    return { ok: true }
  }))

  // chat:cancel
  ipcMain.handle(IPC_CANCEL, wrapHandler(IPC_CANCEL, async (_e, arg: IpcCancelArg) => {
    const sess = mgr.get(arg.session_id)
    if (sess?.runner) sess.runner.cancel()
    return { ok: true }
  }))

  // chat:decide_gate → 调 KE HTTP endpoint
  ipcMain.handle(IPC_DECIDE_GATE, wrapHandler(IPC_DECIDE_GATE, async (_e, arg: IpcDecideGateArg) => {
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
  }))

  // chat:upload_file
  ipcMain.handle(IPC_UPLOAD_FILE, wrapHandler(IPC_UPLOAD_FILE, async (_e, arg: IpcUploadFileArg) => {
    const uploadBase = process.env.OMNI_UPLOAD_BASE || path.join(os.homedir(), '.omni-desktop', 'uploads')
    const dir = path.join(uploadBase, arg.session_id)
    await fs.mkdir(dir, { recursive: true })
    const ext = path.extname(arg.file.name) || '.bin'
    const uuid = crypto.randomUUID()
    const target = path.join(dir, `${uuid}${ext}`)
    await fs.writeFile(target, Buffer.from(arg.file.data))
    // 全量多模态: 返 omni-file:// 形态 (renderer 能内联渲染上传图的预览缩略图);
    // 这个 url 经 fileUrlToHostPath 仍能解回宿主路径 (send_prompt 注入给 claude Read).
    const url = toRendererUrl(`file://${target.replace(/\\/g, '/')}`)
    return { url, filename: arg.file.name, size: arg.file.data.byteLength, mime: arg.file.type }
  }))

  // media:download — 内联图/视频"下载"按钮.
  //   omni-file:// 本地文件 → 读宿主路径; data: → 解 base64; http(s) → net.fetch.
  //   弹原生保存对话框, 落盘. 用户取消返 { ok:true, canceled:true }.
  ipcMain.handle(IPC_MEDIA_DOWNLOAD, wrapHandler(IPC_MEDIA_DOWNLOAD,
    async (e, arg: IpcMediaDownloadArg): Promise<MediaDownloadResult> => {
      try {
        const { buf, defaultName } = await resolveMediaBytes(arg.url, arg.suggested_name)
        const win = BrowserWindow.fromWebContents(e.sender)
        const opts: Electron.SaveDialogOptions = { defaultPath: defaultName }
        const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
        if (res.canceled || !res.filePath) return { ok: true, canceled: true }
        await fs.writeFile(res.filePath, buf)
        return { ok: true, path: res.filePath }
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      }
    }))

  // settings:get / update
  ipcMain.handle(IPC_GET_SETTINGS, wrapHandler(IPC_GET_SETTINGS, async () => getSettings()))
  ipcMain.handle(IPC_UPDATE_SETTINGS, wrapHandler(IPC_UPDATE_SETTINGS, async (_e, patch: Partial<AppSettings>) => {
    const newSettings = updateSettings(patch)
    if ('autoStart' in patch) applyAutostart()
    if ('globalShortcut' in patch) {
      registerGlobalShortcut(() => BrowserWindow.getAllWindows()[0] || null)
    }
    return newSettings
  }))

  // system:detect_claude
  ipcMain.handle(IPC_DETECT_CLAUDE, wrapHandler(IPC_DETECT_CLAUDE, async () => {
    const extra = getSettings().claudeCliPath ? [getSettings().claudeCliPath!] : []
    return await detectClaudeCli(extra)
  }))

  // system:pick_directory — 让 SettingsPanel 弹原生文件夹选择器选 defaultProjectDir
  ipcMain.handle(IPC_PICK_DIRECTORY, wrapHandler(IPC_PICK_DIRECTORY, async (e, arg: { defaultPath?: string } = {}) => {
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
  }))

  // omni:start / stop / status — 走桌面"启动 omni.bat"/"关闭 omni.bat" (SoT)
  ipcMain.handle(IPC_OMNI_START, wrapHandler(IPC_OMNI_START, async () => omniStart()))
  ipcMain.handle(IPC_OMNI_STOP, wrapHandler(IPC_OMNI_STOP, async () => omniStop()))
  ipcMain.handle(IPC_OMNI_STATUS, wrapHandler(IPC_OMNI_STATUS, async () => omniStatus()))

  // === 平台登录 (2026-06-03) ===
  //
  // platform:login — 宿主 spawn _login_platform.py 弹可见 Chromium 给老板扫码;
  //   detached+unref 不阻塞 (登录最多 5 分钟). 返 {ok} (spawn 成功即 ok, 登录结果
  //   靠面板轮询 auth-status 判断).
  // platform:authStatus — 查 scout cookie 状态 (三平台 has_cookies), 2s 超时 fail-open.
  ipcMain.handle(IPC_PLATFORM_LOGIN, wrapHandler(IPC_PLATFORM_LOGIN,
    async (_e, arg: IpcPlatformLoginArg): Promise<PlatformLoginResult> => spawnPlatformLogin(arg.platform)))
  ipcMain.handle(IPC_PLATFORM_AUTH_STATUS, wrapHandler(IPC_PLATFORM_AUTH_STATUS,
    async (): Promise<PlatformAuthStatusResult> => platformAuthStatus()))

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

  ipcMain.handle(IPC_TAB_CREATE, wrapHandler(IPC_TAB_CREATE, async (_e, arg: IpcTabCreateArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.createTab(arg)
    _tabsState.set(arg.id, arg)
    persist()
    return { ok: true }
  }))

  ipcMain.handle(IPC_TAB_CLOSE, wrapHandler(IPC_TAB_CLOSE, async (_e, arg: IpcTabCloseArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.closeTab(arg.id)
    _tabsState.delete(arg.id)
    if (_activeTabId === arg.id) _activeTabId = null
    persist()
    return { ok: true }
  }))

  ipcMain.handle(IPC_TAB_SWITCH, wrapHandler(IPC_TAB_SWITCH, async (_e, arg: IpcTabSwitchArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) throw new Error('browser_view_manager_not_initialized')
    mgr.switchTab(arg.id)
    _activeTabId = arg.id
    persist()
    return { ok: true }
  }))

  ipcMain.handle(IPC_TAB_LIST, wrapHandler(IPC_TAB_LIST, async () => {
    const mgr = getBrowserViewManager()
    if (!mgr) return { tabs: [], activeId: null }
    return mgr.listTabs()
  }))

  ipcMain.handle(IPC_TAB_SET_PATH, wrapHandler(IPC_TAB_SET_PATH, async (_e, arg: IpcTabSetPathArg) => {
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
  }))

  ipcMain.handle(IPC_TAB_SET_BOUNDS, wrapHandler(IPC_TAB_SET_BOUNDS, async (_e, arg: IpcTabSetBoundsArg) => {
    const mgr = getBrowserViewManager()
    if (!mgr) return { ok: true }  // 还没 init 时静默 (renderer 可能比 main 先 mount)
    mgr.setBounds(arg)
    return { ok: true }
  }))

  // === 反馈飞轮 (2026-05-28 phase A) ===
  //
  // 老板对 AI 消息点 👍/👎 → 转发到 KE REST endpoint
  // POST /api/v1/mcp/messages/rate     (会话级 message 评分)
  // POST /api/v1/mcp/tool-calls/<id>/rate (tool call 级评分)
  //
  // 不走 Human Gate (老板 hover 触发, 走 gate 太重). KE 不可达时返
  // { ok:false, error:'ke_unreachable' } — renderer 显个 toast 但不影响业务.
  // 客户端字段固定 'desktop', 区分 web 版 /chat 跟 orch 远程触发.
  ipcMain.handle(IPC_RATE_MESSAGE, wrapHandler(IPC_RATE_MESSAGE, async (_e, arg: IpcRateMessageArg): Promise<RateResponse> => {
    const base = getSettings().omniKeUrl
    try {
      const resp = await fetch(`${base}/api/v1/mcp/messages/rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...arg, client: arg.client || 'desktop' }),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      return { ok: true, ...(data as Record<string, unknown>) }
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    }
  }))

  ipcMain.handle(IPC_RATE_TOOL_CALL, wrapHandler(IPC_RATE_TOOL_CALL, async (_e, arg: IpcRateToolCallArg): Promise<RateResponse> => {
    const base = getSettings().omniKeUrl
    // 按 tool_name 评最近一条（桌面拿不到 mcp.tool_calls.id）→ KE rate-recent 解析 call_id
    try {
      const resp = await fetch(`${base}/api/v1/mcp/tool-calls/rate-recent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(arg),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      return { ok: true, ...(data as Record<string, unknown>) }
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    }
  }))

  // === 工具全集面板 (2026-06-12) ===
  //
  // 78 个 MCP tool 的目录 + 按名执行, 转发 KE catalog REST:
  // - GET  /api/v1/mcp/catalog/tools  目录 (name/description/input_schema/require_approval)
  // - POST /api/v1/mcp/catalog/exec   执行 {tool_name, args} → 工具原始返回
  // 目录 10s 超时; 执行 420s (LLM 长工具最长 ~6 分钟). KE 不可达返 ok:false 不抛.
  ipcMain.handle(IPC_TOOL_CATALOG, wrapHandler(IPC_TOOL_CATALOG, async (): Promise<ToolCatalogResult> => {
    const base = getSettings().omniKeUrl
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 10_000)
    try {
      const resp = await fetch(`${base}/api/v1/mcp/catalog/tools`, { signal: ac.signal })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      return data as ToolCatalogResult
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    } finally {
      clearTimeout(timer)
    }
  }))

  ipcMain.handle(IPC_TOOL_EXEC, wrapHandler(IPC_TOOL_EXEC, async (_e, arg: IpcExecToolArg): Promise<Record<string, unknown>> => {
    const base = getSettings().omniKeUrl
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 420_000)
    try {
      const resp = await fetch(`${base}/api/v1/mcp/catalog/exec`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tool_name: arg.tool_name, args: arg.args || {} }),
        signal: ac.signal,
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        // 404 unknown_tool / 422 bad_args / 500 — body 透传给前端看 error/hint
        return { ok: false, http_status: resp.status, ...(data as Record<string, unknown>) }
      }
      return data as Record<string, unknown>
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    } finally {
      clearTimeout(timer)
    }
  }))

  // === 工具模型配置面板 (2026-06-12) ===
  //
  // 每个 LLM 工具内部调用哪个 provider/model, 转发 KE catalog REST:
  // - GET    /api/v1/mcp/catalog/tool-models              全量 (tools/default/providers)
  // - PUT    /api/v1/mcp/catalog/tool-models              覆盖单工具 {tool_name, provider, model, ...}
  // - DELETE /api/v1/mcp/catalog/tool-models/{tool_name}  恢复默认
  // 保存即热生效 (KE mtime 缓存, 无需重启). KE 不可达返 ok:false 不抛.
  ipcMain.handle(IPC_TOOL_MODELS_GET, wrapHandler(IPC_TOOL_MODELS_GET, async (): Promise<ToolModelsResult> => {
    const base = getSettings().omniKeUrl
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 10_000)
    try {
      const resp = await fetch(`${base}/api/v1/mcp/catalog/tool-models`, { signal: ac.signal })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      return data as ToolModelsResult
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    } finally {
      clearTimeout(timer)
    }
  }))

  ipcMain.handle(IPC_TOOL_MODELS_PUT, wrapHandler(IPC_TOOL_MODELS_PUT,
    async (_e, arg: IpcPutToolModelArg): Promise<ToolModelMutateResult> => {
      const base = getSettings().omniKeUrl
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), 10_000)
      try {
        const resp = await fetch(`${base}/api/v1/mcp/catalog/tool-models`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(arg),
          signal: ac.signal,
        })
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok) {
          return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
        }
        return data as ToolModelMutateResult
      } catch (e) {
        return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
      } finally {
        clearTimeout(timer)
      }
    }))

  ipcMain.handle(IPC_TOOL_MODELS_DELETE, wrapHandler(IPC_TOOL_MODELS_DELETE,
    async (_e, arg: { tool_name: string }): Promise<ToolModelMutateResult> => {
      const base = getSettings().omniKeUrl
      const ac = new AbortController()
      const timer = setTimeout(() => ac.abort(), 10_000)
      try {
        const resp = await fetch(`${base}/api/v1/mcp/catalog/tool-models/${encodeURIComponent(arg.tool_name)}`, {
          method: 'DELETE',
          signal: ac.signal,
        })
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok) {
          return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
        }
        return data as ToolModelMutateResult
      } catch (e) {
        return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
      } finally {
        clearTimeout(timer)
      }
    }))

  // chat:transcribe_audio — 本地语音转文字（桌面录音 webm → KE faster-whisper → 文字填输入框）
  // KE 不可达/转写失败返 {ok:false}，renderer 提示老板手打，不崩。转写慢(medium CPU 数秒)，不设超时。
  ipcMain.handle(IPC_TRANSCRIBE_AUDIO, wrapHandler(IPC_TRANSCRIBE_AUDIO, async (_e, arg: IpcTranscribeAudioArg): Promise<TranscribeResponse> => {
    const base = getSettings().omniKeUrl
    try {
      const fd = new FormData()
      const ext = (arg.mime || '').includes('wav') ? 'wav' : 'webm'
      fd.append('audio', new Blob([arg.audio], { type: arg.mime || 'audio/webm' }), `rec.${ext}`)
      const resp = await fetch(`${base}/api/v1/transcribe`, { method: 'POST', body: fd })
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string }
      if (!resp.ok || !data.ok) {
        return { ok: false, error: data.error || `http_${resp.status}` }
      }
      return { ok: true, text: data.text || '' }
    } catch (e) {
      return { ok: false, error: 'ke_unreachable' }
    }
  }))

  // === Bug 记忆库 (2026-05-28 phase A+) ===
  //
  // 老板痛点: bug 修了第二次还要修. 三个 endpoint 转发到 KE:
  // - POST   /api/v1/mcp/bugs                老板手报 bug (或自动从最近日志归档)
  // - GET    /api/v1/mcp/bugs?unfixed_only=  列表 (Bug 库 UI 抽屉拉)
  // - PATCH  /api/v1/mcp/bugs/{bug_id}       标已修 / 编辑 root_cause/fix_recipe
  //
  // KE 不可达时返 ok:false 不抛, renderer 显 toast (跟 RATE 一致风格).
  ipcMain.handle(IPC_REPORT_BUG, wrapHandler(IPC_REPORT_BUG, async (_e, arg: IpcReportBugArg): Promise<ReportBugResponse> => {
    const base = getSettings().omniKeUrl
    try {
      const resp = await fetch(`${base}/api/v1/mcp/bugs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...arg, client: arg.client || 'desktop' }),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      return { ok: true, ...(data as Record<string, unknown>) }
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    }
  }))

  ipcMain.handle(IPC_LIST_BUGS, wrapHandler(IPC_LIST_BUGS, async (_e, arg: IpcListBugsArg = {}): Promise<ListBugsResponse> => {
    const base = getSettings().omniKeUrl
    const params = new URLSearchParams()
    // 默认只看未修 (老板对话提示: "默认 unfixed_only=true")
    const unfixedOnly = arg.unfixed_only !== false
    params.set('unfixed_only', unfixedOnly ? 'true' : 'false')
    if (arg.tags && arg.tags.length > 0) {
      for (const t of arg.tags) params.append('tags', t)
    }
    if (typeof arg.limit === 'number') params.set('limit', String(arg.limit))
    try {
      const resp = await fetch(`${base}/api/v1/mcp/bugs?${params.toString()}`)
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      // KE 返 { bugs: [...] } 或直接数组, 容忍两种
      const bugs = Array.isArray(data) ? data : (data as { bugs?: unknown }).bugs
      return { ok: true, bugs: Array.isArray(bugs) ? (bugs as ListBugsResponse['bugs']) : [] }
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    }
  }))

  ipcMain.handle(IPC_UPDATE_BUG, wrapHandler(IPC_UPDATE_BUG, async (_e, arg: IpcUpdateBugArg): Promise<UpdateBugResponse> => {
    const base = getSettings().omniKeUrl
    const { bug_id, ...body } = arg
    try {
      const resp = await fetch(`${base}/api/v1/mcp/bugs/${encodeURIComponent(bug_id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await resp.json().catch(() => ({}))
      if (!resp.ok) {
        return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}`, detail: JSON.stringify(data).slice(0, 500) }
      }
      const bug = (data as { bug?: unknown }).bug ?? data
      return { ok: true, bug: bug as UpdateBugResponse['bug'] }
    } catch (e) {
      return { ok: false, error: 'ke_unreachable', detail: (e as Error).message }
    }
  }))

  // === 原生分析界面 MVP (蓝图 §6 看见+决策, 2026-06-02) ===
  //
  // 桌面 renderer 自研 BI (覆盖 R-8). 取数走 pg 直查 (analytics-queries.ts),
  // 写侧 markHandled/markExpected 也直查; resolveProposal/explainAnomaly 走 KE REST.
  // 全 fail-open: 查/写失败返 { ok:false, error } 不抛 (renderer 显空态/toast 不崩).

  // analytics:globalHealth — 全局健康趋势 (近 days 天多指标按日聚合 + 每指标 as_of)
  ipcMain.handle(IPC_ANALYTICS_GLOBAL_HEALTH, wrapHandler(IPC_ANALYTICS_GLOBAL_HEALTH,
    async (_e, arg: IpcAnalyticsGlobalHealthArg = {}): Promise<AnalyticsGlobalHealthResult> => {
      const days = typeof arg.days === 'number' && arg.days > 0 ? arg.days : 14
      const platform = arg.platform || 'douyin'
      try {
        return await analytics.globalHealth(days, platform)
      } catch (e) {
        return { ok: false, platform, days, series: [], error: (e as Error).message }
      }
    }))

  // analytics:anomalies — 未处理未 expected 的异动, 按 severity + detected_at
  ipcMain.handle(IPC_ANALYTICS_ANOMALIES, wrapHandler(IPC_ANALYTICS_ANOMALIES,
    async (_e, arg: IpcAnalyticsAnomaliesArg = {}): Promise<AnalyticsAnomaliesResult> => {
      const limit = typeof arg.limit === 'number' && arg.limit > 0 ? arg.limit : 30
      try {
        return await analytics.anomalies(limit)
      } catch (e) {
        return { ok: false, anomalies: [], error: (e as Error).message }
      }
    }))

  // analytics:drilldown — 平台→品类→sku 聚合树 (先抖音)
  ipcMain.handle(IPC_ANALYTICS_DRILLDOWN, wrapHandler(IPC_ANALYTICS_DRILLDOWN,
    async (_e, arg: IpcAnalyticsDrilldownArg): Promise<AnalyticsDrilldownResult> => {
      const days = typeof arg.days === 'number' && arg.days > 0 ? arg.days : 14
      const platform = arg.platform || 'douyin'
      try {
        return await analytics.drilldown(arg.metric_name, days, platform)
      } catch (e) {
        return { ok: false, metric_name: arg.metric_name, days, as_of: null, platforms: [], error: (e as Error).message }
      }
    }))

  // analytics:proposals — 诊断官分析侧改进建议 (mode='analysis', status='open')
  ipcMain.handle(IPC_ANALYTICS_PROPOSALS, wrapHandler(IPC_ANALYTICS_PROPOSALS,
    async (_e, arg: IpcAnalyticsProposalsArg = {}): Promise<AnalyticsProposalsResult> => {
      const limit = typeof arg.limit === 'number' && arg.limit > 0 ? arg.limit : 50
      try {
        return await analytics.proposals(limit)
      } catch (e) {
        return { ok: false, proposals: [], error: (e as Error).message }
      }
    }))

  // analytics:markHandled — 异动标已处理
  ipcMain.handle(IPC_ANALYTICS_MARK_HANDLED, wrapHandler(IPC_ANALYTICS_MARK_HANDLED,
    async (_e, arg: IpcAnalyticsMarkHandledArg): Promise<AnalyticsMutateResult> => {
      try {
        return await analytics.markHandled(arg.id)
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }))

  // analytics:markExpected — 异动标"这是预期" + 登记 mvp_expected_event 窗口
  ipcMain.handle(IPC_ANALYTICS_MARK_EXPECTED, wrapHandler(IPC_ANALYTICS_MARK_EXPECTED,
    async (_e, arg: IpcAnalyticsMarkExpectedArg): Promise<AnalyticsMutateResult> => {
      const days = typeof arg.days === 'number' && arg.days >= 0 ? arg.days : 7
      try {
        return await analytics.markExpected(arg.id, arg.reason, days)
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }))

  // analytics:resolveProposal — 三态拍板, 走 KE REST 复用 snooze/resolved_at 逻辑 (禁漂移)
  ipcMain.handle(IPC_ANALYTICS_RESOLVE_PROPOSAL, wrapHandler(IPC_ANALYTICS_RESOLVE_PROPOSAL,
    async (_e, arg: IpcAnalyticsResolveProposalArg): Promise<AnalyticsMutateResult> => {
      const base = getSettings().omniKeUrl
      try {
        const resp = await fetch(`${base}/api/v1/mcp/proposals/${encodeURIComponent(arg.id)}/resolve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: arg.action,
            note: arg.note || null,
            snooze_days: typeof arg.snooze_days === 'number' ? arg.snooze_days : 7,
          }),
        })
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok) {
          return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}` }
        }
        return { ok: true }
      } catch (e) {
        return { ok: false, error: 'ke_unreachable' + ': ' + (e as Error).message }
      }
    }))

  // analytics:explainAnomaly — "问原因" 走 KE REST GET; endpoint 没就绪时 fail-open 提示
  ipcMain.handle(IPC_ANALYTICS_EXPLAIN_ANOMALY, wrapHandler(IPC_ANALYTICS_EXPLAIN_ANOMALY,
    async (_e, arg: IpcAnalyticsExplainAnomalyArg): Promise<AnalyticsExplainResult> => {
      const base = getSettings().omniKeUrl
      try {
        const resp = await fetch(`${base}/api/v1/mcp/explain-anomaly?anomaly_id=${encodeURIComponent(String(arg.id))}`)
        if (resp.status === 404) {
          return { ok: false, error: 'not_ready', detail: '归因功能还没上线（另一 agent 在加），稍后再试' }
        }
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok) {
          return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}` }
        }
        const d = data as Record<string, unknown>
        const explanation =
          (typeof d.explanation === 'string' && d.explanation) ||
          (typeof d.result === 'string' && d.result) ||
          (typeof d.text === 'string' && d.text) ||
          JSON.stringify(d)
        return { ok: true, explanation: explanation as string }
      } catch (e) {
        return { ok: false, error: 'ke_unreachable', detail: '归因服务连不上：' + (e as Error).message }
      }
    }))

  // === 桌面分析面 2.0 强可视化 BI (蓝图 §6, 2026-06-03) ===
  //
  // 取数走 pg 直查 (analytics-queries 新增函数) + KE REST (AI 分析/问数).
  // 全 fail-open: 查/写失败返 { ok:false, error } 不抛 (renderer 显空态/降级提示).

  // analytics:dimensions — 维度选项 (筛选器下拉用)
  ipcMain.handle(IPC_ANALYTICS_DIMENSIONS, wrapHandler(IPC_ANALYTICS_DIMENSIONS,
    async (): Promise<AnalyticsDimensionsResult> => {
      try {
        return await analytics.dimensions()
      } catch (e) {
        return { ok: false, platforms: [], categories: [], skus: [], error: (e as Error).message }
      }
    }))

  // analytics:kpiSnapshot — 单值卡 (值 + 同环比 + 同行分位)
  ipcMain.handle(IPC_ANALYTICS_KPI_SNAPSHOT, wrapHandler(IPC_ANALYTICS_KPI_SNAPSHOT,
    async (_e, arg: AnalyticsQueryArg & { metric_names: string[] }): Promise<AnalyticsKpiSnapshotResult> => {
      try {
        return await analytics.kpiSnapshot(arg.metric_names || [], arg.range, arg.filter)
      } catch (e) {
        return { ok: false, kpis: [], error: (e as Error).message }
      }
    }))

  // analytics:metricSeries — 趋势线 (带同环比 + 同行基准)
  ipcMain.handle(IPC_ANALYTICS_METRIC_SERIES, wrapHandler(IPC_ANALYTICS_METRIC_SERIES,
    async (_e, arg: AnalyticsMetricSeriesArg): Promise<AnalyticsMetricSeriesResult> => {
      try {
        return await analytics.metricSeries(
          arg.metric_names || [], arg.range, arg.filter,
          arg.with_compare !== false, arg.with_benchmark === true,
        )
      } catch (e) {
        return { ok: false, trends: [], error: (e as Error).message }
      }
    }))

  // analytics:drilldownDeep — 深度下钻 (一层一层)
  ipcMain.handle(IPC_ANALYTICS_DRILLDOWN_DEEP, wrapHandler(IPC_ANALYTICS_DRILLDOWN_DEEP,
    async (_e, arg: AnalyticsDrilldownDeepArg): Promise<AnalyticsDrilldownDeepResult> => {
      try {
        return await analytics.drilldownDeep(arg)
      } catch (e) {
        return { ok: false, metric_name: arg.metric_name, level: arg.level, as_of: null, total: 0, nodes: [], error: (e as Error).message }
      }
    }))

  // analytics:funnel — 漏斗 (曝光→点击→支付)
  ipcMain.handle(IPC_ANALYTICS_FUNNEL, wrapHandler(IPC_ANALYTICS_FUNNEL,
    async (_e, arg: AnalyticsQueryArg): Promise<AnalyticsFunnelResult> => {
      try {
        return await analytics.funnel(arg.range, arg.filter)
      } catch (e) {
        return { ok: false, as_of: null, stages: [], error: (e as Error).message }
      }
    }))

  // analytics:rank — 排行榜 (商品榜/货品结构)
  ipcMain.handle(IPC_ANALYTICS_RANK, wrapHandler(IPC_ANALYTICS_RANK,
    async (_e, arg: AnalyticsRankArg): Promise<AnalyticsRankResult> => {
      try {
        return await analytics.rank(arg)
      } catch (e) {
        return { ok: false, metric_name: arg.metric_name, as_of: null, total: 0, rows: [], error: (e as Error).message }
      }
    }))

  // analytics:fiveA — 5A 人群分层 + 行业对标
  ipcMain.handle(IPC_ANALYTICS_FIVE_A, wrapHandler(IPC_ANALYTICS_FIVE_A,
    async (_e, arg: AnalyticsQueryArg): Promise<AnalyticsFiveAResult> => {
      try {
        return await analytics.fiveA(arg.range, arg.filter)
      } catch (e) {
        return {
          ok: false, as_of: null, layers: [], total: null, industry_rank: null,
          benchmark: { top20: null, top50: null, top100: null },
          a3_cover: null, a3_inflow_rate: null, error: (e as Error).message,
        }
      }
    }))

  // analytics:assetPerf — 投后表现 ("哪套内容真带货")
  ipcMain.handle(IPC_ANALYTICS_ASSET_PERF, wrapHandler(IPC_ANALYTICS_ASSET_PERF,
    async (_e, arg: { limit?: number } = {}): Promise<AnalyticsAssetPerfResult> => {
      const limit = typeof arg.limit === 'number' && arg.limit > 0 ? arg.limit : 30
      try {
        return await analytics.assetPerf(limit)
      } catch (e) {
        return { ok: false, rows: [], error: (e as Error).message }
      }
    }))

  // analytics:aiAnalysis — AI 综合经营分析 (KE REST; sibling agent 出, 未就绪降级).
  //   先试 POST /api/v1/mcp/analysis/comprehensive; 404/连不上 → fail-open 提示.
  //   兼容两种返回: { sections:[...] } 结构化 或 { markdown / result / text } 纯文本.
  ipcMain.handle(IPC_ANALYTICS_AI_ANALYSIS, wrapHandler(IPC_ANALYTICS_AI_ANALYSIS,
    async (_e, arg: AnalyticsAiAnalysisArg): Promise<AnalyticsAiAnalysisResult> => {
      const base = getSettings().omniKeUrl
      try {
        const resp = await fetch(`${base}/api/v1/mcp/analysis/comprehensive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ range: arg.range, filter: arg.filter || {}, focus: arg.focus || null, face: arg.face || 'owner' }),
        })
        if (resp.status === 404) {
          return { ok: false, error: 'not_ready', detail: 'AI 综合分析还没上线（另一 agent 在加），稍后再试' }
        }
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok) {
          return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}` }
        }
        const d = data as Record<string, unknown>
        const sections = Array.isArray(d.sections) ? (d.sections as AiAnalysisSection[]) : undefined
        const markdown =
          (typeof d.markdown === 'string' && d.markdown) ||
          (typeof d.result === 'string' && d.result) ||
          (typeof d.text === 'string' && d.text) || undefined
        return { ok: true, sections, markdown, as_of: (typeof d.as_of === 'string' ? d.as_of : null) }
      } catch (e) {
        return { ok: false, error: 'ke_unreachable', detail: 'AI 分析服务连不上：' + (e as Error).message }
      }
    }))

  // analytics:nlQuery — 自然语言问数 (KE REST; 未就绪降级).
  //   POST /api/v1/mcp/analysis/nl-query; 兼容 { answer, table } 或纯文本.
  ipcMain.handle(IPC_ANALYTICS_NL_QUERY, wrapHandler(IPC_ANALYTICS_NL_QUERY,
    async (_e, arg: AnalyticsNlQueryArg): Promise<AnalyticsNlQueryResult> => {
      const base = getSettings().omniKeUrl
      try {
        const resp = await fetch(`${base}/api/v1/mcp/analysis/nl-query`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: arg.question, range: arg.range || null, filter: arg.filter || {} }),
        })
        if (resp.status === 404) {
          return { ok: false, error: 'not_ready', detail: '问数功能还没上线（另一 agent 在加），稍后再试' }
        }
        const data = await resp.json().catch(() => ({}))
        if (!resp.ok) {
          return { ok: false, error: (data as { error?: string }).error || `http_${resp.status}` }
        }
        const d = data as Record<string, unknown>
        const answer =
          (typeof d.answer === 'string' && d.answer) ||
          (typeof d.result === 'string' && d.result) ||
          (typeof d.text === 'string' && d.text) || undefined
        const table = (d.table && typeof d.table === 'object')
          ? (d.table as AnalyticsNlQueryResult['table']) : undefined
        return { ok: true, answer, table }
      } catch (e) {
        return { ok: false, error: 'ke_unreachable', detail: '问数服务连不上：' + (e as Error).message }
      }
    }))

  // analytics:dim — 通用维表读取 (BI 2.0 14 张维表, pg 直查白名单).
  ipcMain.handle(IPC_ANALYTICS_DIM, wrapHandler(IPC_ANALYTICS_DIM,
    async (_e, arg: AnalyticsDimArg) => {
      try {
        return await analytics.dimTable(arg)
      } catch (e) {
        return { ok: false, table: arg?.table || '', columns: [], rows: [], error: (e as Error).message }
      }
    }))

  // analytics:contentProduction — 内容效果/出片产能 (读 pipeline schema).
  ipcMain.handle(IPC_ANALYTICS_CONTENT_PRODUCTION, wrapHandler(IPC_ANALYTICS_CONTENT_PRODUCTION,
    async (): Promise<AnalyticsContentProductionResult> => {
      try {
        return await analytics.contentProduction()
      } catch (e) {
        return {
          ok: false, as_of: null, funnel: [], script_kinds: [], asset_types: [], timeline: [],
          totals: { matrix_runs: 0, audience_runs: 0, scripts: 0, assets: 0, assets_adopted: 0, assets_with_metrics: 0 },
          error: (e as Error).message,
        }
      }
    }))

  // === 经济账（BI 第 4 面，2026-06-11） ===
  //
  // pg 直查 accounting schema (economics-queries.ts), 员工口径 (visibility
  // public+shared 硬编码, 真实成本只走聊天 MCP tool). 全 fail-open.

  // analytics:econOverview — 经济总览 (每 active SKU 一行经济卡)
  ipcMain.handle(IPC_ANALYTICS_ECON_OVERVIEW, wrapHandler(IPC_ANALYTICS_ECON_OVERVIEW,
    async (): Promise<EconOverviewResult> => {
      try {
        return await economics.econOverview()
      } catch (e) {
        return { ok: false, rows: [], fee_rate: 0.05, fee_rate_source: 'default', as_of: null, error: (e as Error).message }
      }
    }))

  // analytics:econBarcodes — 工厂单品 (条码) 清单 (渠道对比选择器数据源)
  ipcMain.handle(IPC_ANALYTICS_ECON_BARCODES, wrapHandler(IPC_ANALYTICS_ECON_BARCODES,
    async (): Promise<EconBarcodesResult> => {
      try {
        return await economics.econBarcodes()
      } catch (e) {
        return { ok: false, rows: [], error: (e as Error).message }
      }
    }))

  // analytics:econChannelCompare — 某条码的渠道对比 (tmall/jd + 抖音参考)
  ipcMain.handle(IPC_ANALYTICS_ECON_CHANNEL_COMPARE, wrapHandler(IPC_ANALYTICS_ECON_CHANNEL_COMPARE,
    async (_e, arg: EconChannelCompareArg): Promise<EconChannelCompareResult> => {
      try {
        return await economics.econChannelCompare(arg.barcode)
      } catch (e) {
        return { ok: false, barcode: arg?.barcode || '', rows: [], price_list: null, douyin_refs: [], error: (e as Error).message }
      }
    }))

  // analytics:econComposition — 成本构成 (渠道 components 展开 / 抖音 cost_items 明细)
  ipcMain.handle(IPC_ANALYTICS_ECON_COMPOSITION, wrapHandler(IPC_ANALYTICS_ECON_COMPOSITION,
    async (_e, arg: EconCompositionArg): Promise<EconCompositionResult> => {
      try {
        return await economics.econComposition(arg || {})
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }))

  // analytics:econLogisticsQuote — 物流报价测算 (重量+目的省→档位价)
  ipcMain.handle(IPC_ANALYTICS_ECON_LOGISTICS_QUOTE, wrapHandler(IPC_ANALYTICS_ECON_LOGISTICS_QUOTE,
    async (_e, arg: EconLogisticsQuoteArg): Promise<EconLogisticsQuoteResult> => {
      try {
        return await economics.econLogisticsQuote(arg)
      } catch (e) {
        return {
          ok: false, weight_kg: null, weight_source: null, dest_province: arg?.dest_province || '',
          price: null, tier: null, extra_per_kg: null, missing_weights: [], carrier: null,
          error: (e as Error).message,
        }
      }
    }))

  // analytics:econLogisticsProvinces — 物流目的省清单 (UI 下拉)
  ipcMain.handle(IPC_ANALYTICS_ECON_LOGISTICS_PROVINCES, wrapHandler(IPC_ANALYTICS_ECON_LOGISTICS_PROVINCES,
    async (): Promise<EconLogisticsProvincesResult> => {
      try {
        return await economics.econLogisticsProvinces()
      } catch (e) {
        return { ok: false, provinces: [], origins: [], carriers: [], error: (e as Error).message }
      }
    }))

  // analytics:econProfitRank — 毛利×销售联动估算排行 (GMV × 单件毛利率)
  ipcMain.handle(IPC_ANALYTICS_ECON_PROFIT_RANK, wrapHandler(IPC_ANALYTICS_ECON_PROFIT_RANK,
    async (_e, arg: { range: AnalyticsRange }): Promise<EconProfitRankResult> => {
      try {
        return await economics.econProfitRank(arg.range)
      } catch (e) {
        return {
          ok: false, rows: [],
          estimate_note: '估算 = SKU 支付GMV × 单件毛利率（员工口径成本），未扣广告费/退款，仅供排序参考',
          as_of: null, error: (e as Error).message,
        }
      }
    }))

  // analytics:ingestNow — 重爬数据: 触发 scout 实时取数→落库 (10 端点+抽取器, 约1-3分钟).
  // 与每日 09:00 cron 同一条链路 (POST /api/v1/scout/metrics/ingest), 跑完面板 bumpRefresh.
  ipcMain.handle(IPC_ANALYTICS_INGEST_NOW, wrapHandler(IPC_ANALYTICS_INGEST_NOW,
    async (): Promise<AnalyticsIngestNowResult> => {
      try {
        // 先同步 SKU (g-list 价格/库存/状态, ~30-90s, fail-open) — 老板语义里"重爬"=全更新
        let skuSynced: number | undefined
        try {
          const sc = new AbortController()
          const st = setTimeout(() => sc.abort(), 120_000)
          try {
            const sresp = await fetch('http://localhost:8009/api/v1/scout/skus/sync', {
              method: 'POST', signal: sc.signal,
            })
            if (sresp.ok) {
              const sdata = await sresp.json() as { ok: boolean; upserted?: number }
              if (sdata.ok) skuSynced = sdata.upserted
            }
          } finally {
            clearTimeout(st)
          }
        } catch { /* SKU 同步失败不挡指标爬取 */ }

        const ctrl = new AbortController()
        const timer = setTimeout(() => ctrl.abort(), 300_000)
        try {
          const resp = await fetch('http://localhost:8009/api/v1/scout/metrics/ingest', {
            method: 'POST', signal: ctrl.signal,
          })
          if (!resp.ok) {
            return { ok: false, error: 'scout_error', detail: `HTTP ${resp.status}` }
          }
          const data = await resp.json() as AnalyticsIngestNowResult
          return { ...data, sku_synced: skuSynced }
        } finally {
          clearTimeout(timer)
        }
      } catch (e) {
        const msg = (e as Error).message || String(e)
        return {
          ok: false,
          error: msg.includes('abort') ? 'timeout' : 'scout_unreachable',
          detail: msg.includes('abort') ? '超 5 分钟未完成（平台可能在卡验证码）' : msg,
        }
      }
    }))
}
