import { useEffect } from 'react'

/**
 * 启动期把 message_count=0 且 created_at < now-1h 的空 session 软删.
 *
 * 老板抱怨"sidebar 堆 8 个空白对话占地方", 大多是误触 + window.api.createSession({})
 * 提前建好的空壳. 1h 后没消息基本可以判废.
 *
 * 只在 ChatLayout mount 时调一次, 避免重复刷.
 */
export function useEmptySessionCleanup(): void {
  useEffect(() => {
    ;(async () => {
      try {
        const all = await window.api.listSessions()
        const oneHourAgo = Date.now() - 60 * 60 * 1000
        const toDelete = all.filter(
          (s) => s.message_count === 0 && new Date(s.created_at).getTime() < oneHourAgo,
        )
        if (toDelete.length > 0) {
          await Promise.all(toDelete.map((s) => window.api.deleteSession(s.id)))
          // eslint-disable-next-line no-console
          console.log(`[cleanup] removed ${toDelete.length} empty sessions`)
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[cleanup] failed:', e)
      }
    })()
  }, [])
}
