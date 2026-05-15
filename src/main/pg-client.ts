import { Pool, type PoolClient } from 'pg'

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
