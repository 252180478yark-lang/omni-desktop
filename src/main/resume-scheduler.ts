// src/main/resume-scheduler.ts
// W7 切片 3: 60s 扫一次 orch.v_resumes_due, 到点 spawn claude --resume.
//
// 老板在 app 上点"3 点续跑"会 INSERT orch.scheduled_resumes (status=pending,
// scheduled_at=15:00); 本 scheduler 每 60s SELECT v_resumes_due (status=pending
// AND scheduled_at <= NOW()), 取出 → mgr.open + mgr.spawn(prompt) → mark
// status=completed/failed.

import { getPgPool } from './pg-client'
import { getSessionManager } from './session-manager'
import { writeTempMcpConfig } from './mcp-config'
import { streamRunnerToAll } from './ipc-handler'

interface DueRow {
  resume_id: string
  session_id: string
  scheduled_at: Date
  resume_prompt: string
  claude_session_id: string
  project_dir: string | null
  session_title: string
}

let _interval: ReturnType<typeof setInterval> | null = null
let _running = false

async function tickOnce(): Promise<void> {
  if (_running) return
  _running = true
  try {
    const pool = getPgPool()
    const r = await pool.query<DueRow>(`SELECT * FROM orch.v_resumes_due LIMIT 5`)
    if (r.rowCount === 0) return
    for (const row of r.rows) {
      // eslint-disable-next-line no-console
      console.log(`[resume-scheduler] firing resume_id=${row.resume_id} session=${row.session_id}`)
      await pool.query(
        `UPDATE orch.scheduled_resumes SET status = 'running' WHERE id = $1`,
        [row.resume_id],
      )
      try {
        const mgr = getSessionManager()
        const mcpConfigPath = await writeTempMcpConfig(row.session_id)
        const sess = mgr.open(row.session_id, {
          mcpConfigPath,
          projectDir: row.project_dir,
        })
        sess.claudeSessionId = row.claude_session_id
        const runner = await mgr.spawn(row.session_id, row.resume_prompt)
        streamRunnerToAll(runner, row.session_id)
        await pool.query(
          `UPDATE orch.scheduled_resumes SET status = 'completed', completed_at = NOW() WHERE id = $1`,
          [row.resume_id],
        )
        // eslint-disable-next-line no-console
        console.log(`[resume-scheduler] resumed ${row.resume_id} OK`)
      } catch (err) {
        const msg = (err as Error).message
        // eslint-disable-next-line no-console
        console.error(`[resume-scheduler] resume_id=${row.resume_id} failed:`, msg)
        await pool.query(
          `UPDATE orch.scheduled_resumes
              SET status = 'failed', last_error = $2, completed_at = NOW()
            WHERE id = $1`,
          [row.resume_id, msg.slice(0, 500)],
        )
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[resume-scheduler] tick error:', (err as Error).message)
  } finally {
    _running = false
  }
}

/**
 * 启动期回收上次崩溃残留的 'running' 行。
 *
 * 一行被标 'running' 后、还没来得及标 completed/failed 时进程挂了（崩溃/强杀），
 * 这行就永远卡在 'running'——v_resumes_due 不再选它（它只选 pending），老板那条
 * "3 点续跑"于是静默丢失，且查不出原因。
 *
 * 单实例锁保证启动这一刻没有任何 resume 真在跑，所以此刻还是 'running' 的行
 * 必然是上次崩溃的残留，安全地重置回 'pending' 让它重新排队。
 */
async function recoverOrphanedResumes(): Promise<void> {
  try {
    const pool = getPgPool()
    const r = await pool.query(
      `UPDATE orch.scheduled_resumes
          SET status = 'pending'
        WHERE status = 'running'`,
    )
    if (r.rowCount && r.rowCount > 0) {
      // eslint-disable-next-line no-console
      console.log(`[resume-scheduler] recovered ${r.rowCount} orphaned 'running' resume(s) → pending`)
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[resume-scheduler] orphan recovery failed:', (err as Error).message)
  }
}

/** main.ts 启动期调一次. 默认 60s 一轮. */
export function startResumeScheduler(intervalMs: number = 60_000): void {
  if (_interval) return
  // 先回收上次崩溃残留的 'running' 行，再开始轮询。
  void recoverOrphanedResumes()
  _interval = setInterval(() => {
    tickOnce().catch(() => undefined)
  }, intervalMs)
  // eslint-disable-next-line no-console
  console.log(`[resume-scheduler] started, every ${intervalMs / 1000}s`)
}

export function stopResumeScheduler(): void {
  if (_interval) {
    clearInterval(_interval)
    _interval = null
  }
}
