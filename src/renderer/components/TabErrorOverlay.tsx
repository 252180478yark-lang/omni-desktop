// src/renderer/components/TabErrorOverlay.tsx
//
// BrowserView 整合 切片 5: tab 加载失败时显错误页 overlay
// 触发: 老板创建/切到一个 tab, BrowserView 加载 http://localhost:3000/<path> 失败
// (例: frontend dev server 没启 → ERR_CONNECTION_REFUSED, error_code -102 / -106).
//
// 设计:
// - absolute inset-0 cover 整个右侧占位区, BrowserView 在底下空白也无所谓
// - 大图标 + 红字提示 + 两个按钮: "启动 omni" (调 omniStart) / "重新加载" (tabSetPath 同 path)
// - 按 "启动 omni" 后改 label 为 "启动中... (等约 60s)", 30s 后自动 reload 一次, 让
//   BrowserView 重新尝试加载. 成功 (did-finish-load) 触发 tab_load_ok 自动清掉 overlay.
import { useEffect, useState } from 'react'
import { AlertCircle, RotateCcw, Play, Loader2 } from 'lucide-react'
import { useTabStore } from '@/hooks/useTabStore'
import { cn } from '@/lib/cn'

interface Props {
  /** ChatLayout 传当前 active tab id; null 时不显 */
  activeTabId: string | null
}

const STARTING_AUTO_RELOAD_MS = 30 * 1000

function describeError(code: number, description: string): string {
  // 常见 Chromium net error 翻译给老板
  switch (code) {
    case -102: return 'localhost:3000 拒绝连接 (ERR_CONNECTION_REFUSED)'
    case -105: return 'DNS 解析失败 (ERR_NAME_NOT_RESOLVED)'
    case -106: return '网络不通 (ERR_INTERNET_DISCONNECTED)'
    case -109: return '主机不存在 (ERR_ADDRESS_UNREACHABLE)'
    case -118: return '连接超时 (ERR_CONNECTION_TIMED_OUT)'
    case -7:   return '请求超时 (ERR_TIMED_OUT)'
    case -21:  return '网络已改变 (ERR_NETWORK_CHANGED)'
    case -2:   return '连接失败 (ERR_FAILED)'
    default:   return `${description || '加载失败'} (${code})`
  }
}

export function TabErrorOverlay({ activeTabId }: Props) {
  const { tabErrors, tabs, reloadTab } = useTabStore()
  // "启动 omni" 按下后的状态; 包 tab id 隔离 (切 tab 不残留)
  const [startingTabId, setStartingTabId] = useState<string | null>(null)

  const err = activeTabId ? tabErrors[activeTabId] : null
  const tab = activeTabId ? tabs.find((t) => t.id === activeTabId) : null

  // 切 tab 或 tab 不存在时清掉 "启动中" 状态
  useEffect(() => {
    if (startingTabId && startingTabId !== activeTabId) {
      setStartingTabId(null)
    }
  }, [activeTabId, startingTabId])

  // 当前 tab 错误清掉 (load_ok 进来) 时, 清掉 "启动中" 状态
  useEffect(() => {
    if (startingTabId && !tabErrors[startingTabId]) {
      setStartingTabId(null)
    }
  }, [startingTabId, tabErrors])

  // "启动 omni" 后 30s 自动 reload 一次, 给 frontend 起来的时间
  useEffect(() => {
    if (!startingTabId) return
    const tid = setTimeout(() => {
      // 自动 reload (如果用户还没手动 reload 的话). 若 tab 已被关或切走仍然安全 (reloadTab 自己 noop).
      reloadTab(startingTabId).catch(() => undefined)
    }, STARTING_AUTO_RELOAD_MS)
    return () => clearTimeout(tid)
  }, [startingTabId, reloadTab])

  if (!activeTabId || !err || !tab) return null

  const handleStartOmni = async () => {
    setStartingTabId(activeTabId)
    try {
      await window.api.omniStart()
    } catch (e) {
      // 启动脚本调用失败 (.bat 不存在等), 退回原状
      console.error('[TabErrorOverlay] omniStart failed:', e)
      setStartingTabId(null)
    }
  }

  const handleReload = () => {
    if (activeTabId) reloadTab(activeTabId).catch(() => undefined)
  }

  const isStarting = startingTabId === activeTabId

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-gemini-soft pointer-events-auto">
      <div
        className={cn(
          'max-w-md w-full mx-8 p-8 rounded-2xl shadow-gemini',
          'bg-gemini-card border border-gemini',
          'flex flex-col items-center text-center gap-4',
        )}
      >
        <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-950 flex items-center justify-center">
          <AlertCircle className="w-8 h-8 text-red-500" />
        </div>

        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-red-600 dark:text-red-400">
            omni 后端未启动
          </h2>
          <p className="text-sm text-gemini-soft">
            无法打开 <span className="font-mono text-gemini">{tab.label}</span>
          </p>
        </div>

        <div className="w-full px-3 py-2 rounded-lg bg-gemini-soft border border-gemini text-xs text-gemini-soft font-mono break-all">
          {describeError(err.errorCode, err.errorDescription)}
        </div>

        <p className="text-xs text-gemini-weak leading-relaxed">
          前端 dev server (<span className="font-mono">localhost:3000</span>) 似乎没起.
          {isStarting ? ' 启动中, 请稍候...' : ' 点下面按钮启动 omni, 等约 60 秒前端就绪后会自动刷新.'}
        </p>

        <div className="flex gap-2 w-full mt-2">
          <button
            onClick={handleStartOmni}
            disabled={isStarting}
            className={cn(
              'flex-1 h-10 inline-flex items-center justify-center gap-2 rounded-lg',
              'text-sm font-medium transition-colors',
              isStarting
                ? 'bg-indigo-300 dark:bg-indigo-800 text-white cursor-wait'
                : 'bg-indigo-500 hover:bg-indigo-600 text-white',
            )}
          >
            {isStarting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                启动中... (等约 60s)
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                启动 omni
              </>
            )}
          </button>
          <button
            onClick={handleReload}
            className={cn(
              'h-10 px-4 inline-flex items-center justify-center gap-2 rounded-lg',
              'text-sm font-medium border border-gemini',
              'text-gemini-soft hover:text-gemini hover:bg-gemini-soft transition-colors',
            )}
            title="重新尝试加载这个 tab"
          >
            <RotateCcw className="w-4 h-4" />
            重新加载
          </button>
        </div>
      </div>
    </div>
  )
}
