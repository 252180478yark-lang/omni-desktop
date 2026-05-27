// src/renderer/components/BrowserViewBoundsSync.tsx
//
// BrowserView 整合 切片 2: 把 renderer 右侧"占位 div"的 rect 推给 main process
// 让 BrowserView 跟着 div 缩放 / 移动. 用 ResizeObserver + window resize 监听.
//
// 当 isAgentActive=true 时 (右侧 div 不渲染), 这个组件 no-op.
//
// 切片 3 polish:
// - activeTabId 改变时强制重测一次 rect (切 tab 时 main 端会切到新 view, bounds
//   要重发一次保证新 view 立刻贴位置)
// - 监听 window focus (用户从 DevTools 切回, 或 alt-tab 回来) 重测一次 — DevTools
//   docked 到底部 / 右侧时 viewport 变化, ResizeObserver 已能捕获大多数, 但 focus
//   safety net 兜底
// - mount 后再 50ms / 200ms 双重重测 (动画 / async render 完了之后稳定值)
import { useEffect, useRef, type RefObject } from 'react'
import { useTabStore } from '@/hooks/useTabStore'

interface Props {
  /** 右侧占位 div 的 ref (ChatLayout 创建并传进来) */
  containerRef: RefObject<HTMLDivElement | null>
}

function debounce<T extends (...args: never[]) => void>(fn: T, wait: number): T {
  let timer: ReturnType<typeof setTimeout> | null = null
  return ((...args: Parameters<T>) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => fn(...args), wait)
  }) as T
}

export function BrowserViewBoundsSync({ containerRef }: Props) {
  const { isAgentActive, activeTabId } = useTabStore()
  const lastRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    // agent active 时主进程那边已 switchTab(null) 把 view 设 0×0, 这里不再 sync
    if (isAgentActive) return

    // forceFresh=true 时绕过去重 (用于 activeTabId 切换强发一次)
    const measureAndPush = (forceFresh: boolean) => {
      const rect = el.getBoundingClientRect()
      const next = {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      }
      if (next.width <= 0 || next.height <= 0) return
      const last = lastRectRef.current
      if (
        !forceFresh && last &&
        last.x === next.x && last.y === next.y &&
        last.width === next.width && last.height === next.height
      ) {
        return
      }
      lastRectRef.current = next
      window.api.tabSetBounds(next).catch(() => undefined)
    }

    const sync = debounce(() => measureAndPush(false), 50)
    // DevTools open/close / window focus 等场景 viewport 抖动后, 强制重发一次
    const forceSync = () => measureAndPush(true)

    const observer = new ResizeObserver(sync)
    observer.observe(el)
    window.addEventListener('resize', sync)
    // 切片 3 polish: 用户从 DevTools 切回来 / alt-tab focus 时 viewport 可能已变, 兜底重测
    window.addEventListener('focus', forceSync)

    // 初始推一次 (forceFresh 因为 activeTabId 改变 main 端切了 view, 旧 bounds 缓存对不上新 view)
    measureAndPush(true)
    // 下一帧 + 200ms 双兜底 (DOM 刚 mount 时 rect 不稳; React layout effect 完了后再测)
    requestAnimationFrame(() => measureAndPush(true))
    const lateTid = setTimeout(() => measureAndPush(true), 200)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', sync)
      window.removeEventListener('focus', forceSync)
      clearTimeout(lateTid)
    }
  }, [isAgentActive, activeTabId, containerRef])

  return null
}
