import Redis from 'ioredis'
import { getSettings } from './settings-store'

type HumanGateNewHandler = (gate: { short_id: string; tool_name: string; summary: string }) => void

let _sub: Redis | null = null
const _handlers = new Set<HumanGateNewHandler>()

export function startRedisSubscriber(): void {
  if (_sub) return
  const url = getSettings().omniRedisUrl
  try {
    _sub = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: 3 })
    _sub.subscribe('mcp.human_gates.new').catch((e) => {
      // eslint-disable-next-line no-console
      console.warn('[redis] subscribe failed:', e)
    })
    _sub.on('message', (channel, payload) => {
      if (channel !== 'mcp.human_gates.new') return
      try {
        const gate = JSON.parse(payload) as { short_id: string; tool_name: string; summary: string }
        for (const h of _handlers) {
          try { h(gate) } catch { /* swallow */ }
        }
      } catch {
        /* swallow */
      }
    })
    _sub.on('error', (e) => {
      // eslint-disable-next-line no-console
      console.warn('[redis] error:', e.message)
    })
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[redis] init failed:', e)
    _sub = null
  }
}

export function onHumanGateNew(handler: HumanGateNewHandler): () => void {
  _handlers.add(handler)
  return () => _handlers.delete(handler)
}

export async function stopRedisSubscriber(): Promise<void> {
  if (_sub) {
    await _sub.quit().catch(() => undefined)
    _sub = null
  }
  _handlers.clear()
}
