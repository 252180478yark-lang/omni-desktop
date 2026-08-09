// src/main/http-server.ts
// W7 切片 2: omni-desktop 暴露 HTTP/WS server, 手机/Mac 通过 cloudflared
// 远程调来跟家里 Win 上的 Claude Code 对话.
//
// 设计:
// - 1:1 镜像现有 IPC handler 路由 (sessions list/create/open/prompt/cancel)
// - 加 W7 切片 3 续跑相关: GET /paused-sessions, POST schedule-resume
// - WS /ws/events 复用 subscribePush, 远程客户端跟本地 BrowserWindow 看到一模一样的流
//
// 认证: Bearer token (HTTP header) / ?token= (WS query). Token 来自 settings.orchToken,
// 第一次启动 ensureOrchToken 生成 32 字节 base64url 持久化.

import express, { type Express, type Request, type Response, type NextFunction } from 'express'
import { WebSocketServer } from 'ws'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { getPgPool } from './pg-client'
import { getSessionManager } from './session-manager'
import { writeTempMcpConfig } from './mcp-config'
import { readSessionHistory, encodeProjectDir } from './history-reader'
import { subscribePush, streamRunnerToAll } from './ipc-handler'
import type { SessionState, RendererPushEvent } from '@shared/types'

let _server: Server | null = null
let _wss: WebSocketServer | null = null

export interface HttpServerHandle {
  port: number
  stop: () => Promise<void>
}

/**
 * 启动 HTTP + WS server. main.ts whenReady 时调一次.
 * 不抛: 端口冲突等错误打 log + 返 null, 不影响 BrowserWindow 启动.
 */
export async function startHttpServer(port: number, token: string): Promise<HttpServerHandle | null> {
  if (_server) {
    // eslint-disable-next-line no-console
    console.warn('[http-server] already running, skip')
    return { port, stop: stopHttpServer }
  }

  const pool = getPgPool()
  const mgr = getSessionManager()
  const app: Express = express()

  app.use(express.json({ limit: '10mb' }))

  // CORS: 个人自用 + 由 cloudflared 边缘 / token 双保险, 全开 *
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization')
    if (req.method === 'OPTIONS') {
      res.sendStatus(204)
      return
    }
    next()
  })

  // Bearer token 中间件 ( /health 跳过 )
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/health') {
      next()
      return
    }
    const authz = (req.headers.authorization as string) || ''
    const provided = authz.startsWith('Bearer ') ? authz.slice(7) : ''
    if (provided !== token) {
      res.status(401).json({ error: 'unauthorized' })
      return
    }
    next()
  })

  // ─── routes ───────────────────────────────────────────────────

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'omni-desktop-orch', version: '0.1.0' })
  })

  // sessions: list
  app.get('/api/sessions', async (_req, res) => {
    try {
      const r = await pool.query(
        `SELECT id, claude_session_id, title, sku_id, project_dir,
                last_message_preview, message_count, status, created_at, updated_at
           FROM mcp.agent_sessions
          WHERE status != 'deleted'
          ORDER BY updated_at DESC
          LIMIT 100`,
      )
      res.json(r.rows)
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // sessions: create
  // project_dir 缺省时 fallback settings.defaultProjectDir (E:\agent\omni)
  // 跟 IPC_CREATE_SESSION 行为对齐: 远程手机/Mac 调也保证 cwd 锁 omni.
  app.post('/api/sessions', async (req, res) => {
    try {
      const { title, sku_id, project_dir } = req.body || {}
      const claudeSessionId = crypto.randomUUID()
      const { getSettings } = await import('./settings-store')
      const finalProjectDir = project_dir || getSettings().defaultProjectDir
      const r = await pool.query(
        `INSERT INTO mcp.agent_sessions (claude_session_id, title, sku_id, project_dir)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [claudeSessionId, title || '新对话', sku_id || null, finalProjectDir],
      )
      res.json(r.rows[0])
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // sessions: update
  app.put('/api/sessions/:id', async (req, res) => {
    try {
      const { title, sku_id, project_dir } = req.body || {}
      const r = await pool.query(
        `UPDATE mcp.agent_sessions
            SET title = COALESCE($2, title),
                sku_id = COALESCE($3, sku_id),
                project_dir = COALESCE($4, project_dir),
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [req.params.id, title || null, sku_id || null, project_dir || null],
      )
      if (r.rowCount === 0) {
        res.status(404).json({ error: 'not_found' })
        return
      }
      res.json(r.rows[0])
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // sessions: delete (soft)
  app.delete('/api/sessions/:id', async (req, res) => {
    try {
      await pool.query(
        `UPDATE mcp.agent_sessions SET status = 'deleted', updated_at = NOW() WHERE id = $1`,
        [req.params.id],
      )
      res.json({ ok: true })
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // sessions: open → { session, history }
  app.post('/api/sessions/:id/open', async (req, res) => {
    try {
      const r = await pool.query<{
        id: string; claude_session_id: string; title: string; sku_id: string | null
        project_dir: string | null
        status: string; created_at: Date; updated_at: Date; message_count: number; last_message_preview: string | null
      }>(
        `SELECT id, claude_session_id, title, sku_id, project_dir, status, created_at, updated_at, message_count, last_message_preview
           FROM mcp.agent_sessions WHERE id = $1`,
        [req.params.id],
      )
      if (r.rowCount === 0) {
        res.status(404).json({ error: 'session_not_found' })
        return
      }
      const row = r.rows[0]
      const mcpConfigPath = await writeTempMcpConfig(row.id)
      const sess = mgr.open(row.id, { mcpConfigPath, projectDir: row.project_dir })
      sess.claudeSessionId = row.claude_session_id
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
      res.json({ session, history })
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // sessions: prompt → spawn claude, runner events 通过 ws 推
  app.post('/api/sessions/:id/prompt', async (req, res) => {
    try {
      const sessionId = req.params.id
      const { prompt } = req.body || {}
      if (typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'prompt required' })
        return
      }
      if (!mgr.has(sessionId)) {
        res.status(409).json({ error: 'session_not_open', hint: 'POST /api/sessions/:id/open first' })
        return
      }
      const runner = await mgr.spawn(sessionId, prompt)
      streamRunnerToAll(runner, sessionId)
      res.json({ ok: true })
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // sessions: cancel
  app.post('/api/sessions/:id/cancel', async (req, res) => {
    try {
      const sess = mgr.get(req.params.id)
      if (sess?.runner) sess.runner.cancel()
      res.json({ ok: true })
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // ─── W7 切片 3 续跑相关 (handler 占位, scheduler.ts 切片 3 加) ───

  // 列撞 limit 挂起的 session
  app.get('/api/paused-sessions', async (_req, res) => {
    try {
      const r = await pool.query(
        `SELECT p.id, p.session_id, p.claude_session_id, p.paused_at,
                p.retry_at_hint, p.reason, p.stderr_excerpt,
                s.title AS session_title, s.project_dir
           FROM orch.paused_sessions p
           JOIN mcp.agent_sessions s ON s.id = p.session_id
          WHERE s.status != 'deleted'
          ORDER BY p.paused_at DESC LIMIT 50`,
      )
      res.json(r.rows)
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // 列已设置的定时续跑
  app.get('/api/scheduled-resumes', async (req, res) => {
    try {
      const status = (req.query.status as string) || 'pending'
      const r = await pool.query(
        `SELECT r.id, r.session_id, r.scheduled_at, r.resume_prompt, r.status,
                r.completed_at, r.last_error, r.created_at,
                s.title AS session_title, s.project_dir
           FROM orch.scheduled_resumes r
           JOIN mcp.agent_sessions s ON s.id = r.session_id
          WHERE r.status = $1 AND s.status != 'deleted'
          ORDER BY r.scheduled_at ASC LIMIT 50`,
        [status],
      )
      res.json(r.rows)
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // 老板手机点"3 点续跑"
  app.post('/api/sessions/:id/schedule-resume', async (req, res) => {
    try {
      const sessionId = req.params.id
      const { scheduled_at, resume_prompt } = req.body || {}
      if (!scheduled_at) {
        res.status(400).json({ error: 'scheduled_at required (ISO 8601)' })
        return
      }
      const r = await pool.query(
        `INSERT INTO orch.scheduled_resumes (session_id, scheduled_at, resume_prompt)
         VALUES ($1, $2, $3) RETURNING *`,
        [sessionId, scheduled_at, resume_prompt || '继续'],
      )
      res.json(r.rows[0])
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // 取消一条已设置的续跑
  app.delete('/api/scheduled-resumes/:id', async (req, res) => {
    try {
      const r = await pool.query(
        `UPDATE orch.scheduled_resumes SET status = 'cancelled'
          WHERE id = $1 AND status = 'pending' RETURNING *`,
        [req.params.id],
      )
      if (r.rowCount === 0) {
        res.status(404).json({ error: 'not_found_or_not_pending' })
        return
      }
      res.json(r.rows[0])
    } catch (err) {
      res.status(500).json({ error: (err as Error).message })
    }
  })

  // ─── WS broadcast ─────────────────────────────────────────────

  _server = createServer(app)
  _wss = new WebSocketServer({ server: _server, path: '/ws/events' })

  _wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', 'http://localhost')
    const provided = url.searchParams.get('token') || ''
    if (provided !== token) {
      ws.close(1008, 'unauthorized')
      return
    }
    const unsubscribe = subscribePush((event: RendererPushEvent) => {
      try {
        ws.send(JSON.stringify(event))
      } catch {
        /* swallow */
      }
    })
    ws.on('close', () => {
      unsubscribe()
    })
    ws.on('error', () => {
      unsubscribe()
    })
    try {
      ws.send(JSON.stringify({ kind: 'hello', service: 'omni-desktop-orch' }))
    } catch { /* swallow */ }
  })

  return new Promise<HttpServerHandle | null>((resolve) => {
    _server!.once('error', (err) => {
      // eslint-disable-next-line no-console
      console.error('[http-server] listen failed:', err.message)
      _server = null
      _wss = null
      resolve(null)
    })
    _server!.listen(port, '0.0.0.0', () => {
      // eslint-disable-next-line no-console
      console.log(`[http-server] listening on 0.0.0.0:${port}`)
      resolve({ port, stop: stopHttpServer })
    })
  })
}

export async function stopHttpServer(): Promise<void> {
  if (_wss) {
    _wss.close()
    _wss = null
  }
  if (_server) {
    await new Promise<void>((resolve) => {
      _server!.close(() => resolve())
    })
    _server = null
  }
}
