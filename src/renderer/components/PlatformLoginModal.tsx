import { useEffect, useRef, useState } from 'react'
import { X, RefreshCw, KeyRound, CheckCircle2, XCircle, Loader2, LogIn } from 'lucide-react'
import { cn } from '@/lib/cn'

/**
 * 平台登录面板 (2026-06-03)
 *
 * 列云图 / 罗盘 / 抖店三平台 cookie 状态 (✅已登录 / ❌未登录或过期) + 登录按钮.
 * 点登录 → Electron main spawn 宿主机 _login_platform.py 弹可见 Chromium 给老板
 * 扫码 (罗盘/抖店扫完要点选店铺进工作台) → 脚本自动存 storage_state.json. 面板
 * 轮询 auth-status (默认 3s, 登录中加快到 1.5s), 检测到该平台 has_cookies 变 true
 * 即恢复并标 ✅.
 *
 * fail-open: auth-status 拿不到 (scout 没起) 显「状态未知」不崩.
 */

interface Props {
  open: boolean
  onClose: () => void
}

// 面板显示名 → 登录脚本参数 (loginArg) + auth-status 里的 key (写死)
interface PlatformDef {
  label: string
  emoji: string
  loginArg: string
  statusKey: string
  hint: string
}

const PLATFORMS: PlatformDef[] = [
  { label: '云图', emoji: '☁️', loginArg: 'yuntu', statusKey: 'yuntu', hint: '巨量云图 — 5A 人群 / 品牌心智' },
  { label: '罗盘', emoji: '🧭', loginArg: 'douyin_compass', statusKey: 'compass', hint: '抖音罗盘 — 扫完要点选店铺进工作台' },
  { label: '抖店', emoji: '🛒', loginArg: 'douyin_shop_admin', statusKey: 'doudian', hint: '抖店后台 — 扫完要点选店铺进工作台' },
]

const POLL_NORMAL_MS = 3000
const POLL_FAST_MS = 1500

export function PlatformLoginModal({ open, onClose }: Props) {
  // 三平台 cookie 状态: statusKey → has_cookies. undefined = 还没拿到
  const [status, setStatus] = useState<Record<string, { has_cookies: boolean }> | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  // 哪些平台正在登录中 (loginArg 集合) — 点登录后进入, 检测到 has_cookies 变 true 退出
  const [loggingIn, setLoggingIn] = useState<Set<string>>(new Set())

  // 用 ref 持有最新登录中集合, 让 setInterval 回调里能加快轮询
  const loggingInRef = useRef(loggingIn)
  loggingInRef.current = loggingIn

  const fetchStatus = async () => {
    const resp = await window.api.platformAuthStatus()
    if (resp.ok && resp.status) {
      setStatus(resp.status)
      setStatusError(null)
      // 哪些登录中的平台已登成 → 退出登录中态
      setLoggingIn((prev) => {
        if (prev.size === 0) return prev
        const next = new Set(prev)
        let changed = false
        for (const p of PLATFORMS) {
          if (prev.has(p.loginArg) && resp.status![p.statusKey]?.has_cookies) {
            next.delete(p.loginArg)
            changed = true
          }
        }
        return changed ? next : prev
      })
    } else {
      setStatus(null)
      setStatusError(resp.error || 'unknown')
    }
  }

  const refresh = async () => {
    setLoading(true)
    await fetchStatus()
    setLoading(false)
  }

  // open 时启动轮询; close 时停. 登录中时用快轮询 (1.5s), 否则 3s.
  useEffect(() => {
    if (!open) return
    void refresh()
    let timer: ReturnType<typeof setTimeout> | null = null
    let cancelled = false
    const loop = () => {
      const interval = loggingInRef.current.size > 0 ? POLL_FAST_MS : POLL_NORMAL_MS
      timer = setTimeout(async () => {
        if (cancelled) return
        await fetchStatus()
        if (!cancelled) loop()
      }, interval)
    }
    loop()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 关闭时清登录中态 (下次打开重新轮询)
  useEffect(() => {
    if (!open) setLoggingIn(new Set())
  }, [open])

  if (!open) return null

  const handleLogin = async (p: PlatformDef) => {
    setLoggingIn((prev) => new Set(prev).add(p.loginArg))
    const resp = await window.api.platformLogin(p.loginArg)
    if (!resp.ok) {
      // spawn 失败 (python 没装等) → 退出登录中态 + 提示
      setLoggingIn((prev) => {
        const next = new Set(prev)
        next.delete(p.loginArg)
        return next
      })
      alert(`登录启动失败: ${resp.error || '未知'}\n（宿主机要有 python + playwright + chromium）`)
    }
    // 成功 spawn: 浏览器已弹出, 后续靠轮询 auth-status 判断登成
  }

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-md rounded-2xl',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-2xl flex flex-col overflow-hidden',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* === header === */}
        <div className="px-5 py-3 border-b border-claude-border dark:border-claude-borderDark flex items-center gap-3 shrink-0">
          <KeyRound className="w-5 h-5 text-claude-accent dark:text-claude-accentDark" />
          <h2 className="text-base font-semibold text-claude-text dark:text-claude-textDark">
            平台登录
          </h2>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => { void refresh() }}
              className="text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark p-1.5 rounded-md"
              title="刷新状态"
            >
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spinner-rotate')} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark p-1.5 rounded-md"
              title="关"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* === 说明 === */}
        <div className="px-5 py-2.5 border-b border-claude-borderSoft dark:border-claude-borderSoftDark shrink-0">
          <p className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark leading-relaxed">
            点「登录」会在本机弹出浏览器，扫码登录后 cookie 自动存好（罗盘/抖店扫完记得点选店铺进工作台）。
          </p>
        </div>

        {/* === 状态未知提示 (scout 没起) === */}
        {statusError && (
          <div className="px-5 py-2 bg-claude-warning/10 border-b border-claude-borderSoft dark:border-claude-borderSoftDark shrink-0">
            <p className="text-[11px] text-claude-warning">
              状态未知，scout 没起？（{statusError}）— 仍可点登录，登完刷新看状态
            </p>
          </div>
        )}

        {/* === 三平台行 === */}
        <div className="p-3 space-y-2">
          {PLATFORMS.map((p) => {
            const hasCookies = status?.[p.statusKey]?.has_cookies === true
            const known = status != null && p.statusKey in status
            const isLoggingIn = loggingIn.has(p.loginArg)
            return (
              <div
                key={p.loginArg}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-claude-md',
                  'bg-claude-bg dark:bg-claude-bgDark',
                  'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                )}
              >
                {/* 图标 + 名 + hint */}
                <div className="text-lg shrink-0 w-7 text-center">{p.emoji}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-claude-text dark:text-claude-textDark">
                    {p.label}
                  </div>
                  <div className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark truncate">
                    {p.hint}
                  </div>
                </div>

                {/* 状态 badge */}
                <div className="shrink-0">
                  {isLoggingIn ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-claude-accent dark:text-claude-accentDark">
                      <Loader2 className="w-3.5 h-3.5 animate-spinner-rotate" />
                      登录中…
                    </span>
                  ) : !known ? (
                    <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
                      未知
                    </span>
                  ) : hasCookies ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-claude-success font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      已登录
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-claude-error">
                      <XCircle className="w-3.5 h-3.5" />
                      未登录/过期
                    </span>
                  )}
                </div>

                {/* 登录 / 重登 按钮 */}
                <button
                  type="button"
                  onClick={() => { void handleLogin(p) }}
                  disabled={isLoggingIn}
                  className={cn(
                    'shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-claude-sm font-medium',
                    'border transition-colors',
                    hasCookies
                      ? 'border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark'
                      : 'bg-claude-accent dark:bg-claude-accentDark text-white border-claude-accent dark:border-claude-accentDark hover:opacity-90',
                    isLoggingIn && 'opacity-50 cursor-wait',
                  )}
                  title={hasCookies ? '重新登录 (cookie 过期或换号时用)' : '登录'}
                >
                  <LogIn className="w-3 h-3" />
                  {hasCookies ? '重登' : '登录'}
                </button>
              </div>
            )
          })}
        </div>

        {/* === 登录中提示条 === */}
        {loggingIn.size > 0 && (
          <div className="px-5 py-2.5 border-t border-claude-borderSoft dark:border-claude-borderSoftDark shrink-0">
            <p className="text-[11px] text-claude-accent dark:text-claude-accentDark leading-relaxed">
              请在弹出的浏览器里扫码（罗盘/抖店扫完点选店铺进工作台），登成后这里会自动变 ✅。
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
