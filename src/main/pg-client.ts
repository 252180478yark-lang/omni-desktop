import { Pool, types, type PoolClient } from 'pg'

// 【日期偏一天修复 · 2026-06-11 数据准确性审计】
// node-postgres 默认把 DATE (OID 1082) 解析成「本地时区午夜的 Date 对象」, 下游再经
// getUTC*/toISOString 取日期时在 UTC+8 全部早一天 (2026-06-09 显示成 06-08)。
// 这里让 DATE 列直接以 'YYYY-MM-DD' 字符串出库 (不做任何时区换算)。
// 注意: timestamptz (created_at 等, OID 1184) 不受影响, 仍是 Date 对象。
types.setTypeParser(1082, (v) => v)

let _pool: Pool | null = null

export function getPgPool(): Pool {
  if (!_pool) {
    _pool = new Pool({
      host: process.env.PGHOST || 'localhost',
      port: parseInt(process.env.PGPORT || '5432'),
      user: process.env.PGUSER || 'omni_user',
      password: process.env.PGPASSWORD || 'omni_pass',
      database: process.env.PGDATABASE || 'omni_vibe_db',
      max: 5,
      idleTimeoutMillis: 30000,
    })
    _pool.on('error', (err) => {
      // eslint-disable-next-line no-console
      console.error('[pg] pool error:', err)
    })
  }
  return _pool
}

export async function endPgPool(): Promise<void> {
  if (_pool) {
    await _pool.end()
    _pool = null
  }
}

export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPgPool().connect()
  try {
    return await fn(client)
  } finally {
    client.release()
  }
}
