import { useState, useEffect, useCallback, useRef } from 'react'
import { Sidebar } from './Sidebar'
import { WelcomeScreen } from './WelcomeScreen'
import { MessageStream } from './MessageStream'
import { StatusBar } from './StatusBar'
import { InputBar } from './InputBar'
import { SettingsPanel } from './SettingsPanel'
import { TabBar } from './TabBar'
import { BrowserViewBoundsSync } from './BrowserViewBoundsSync'
import { TabErrorOverlay } from './TabErrorOverlay'
import { CommandPalette } from './CommandPalette'
import type { ChatAttachment } from '@shared/types'
import { useAgentChat } from '@/hooks/useAgentChat'
import { useNotification } from '@/hooks/useNotification'
import { useDarkMode } from '@/hooks/useDarkMode'
import { useEmptySessionCleanup } from '@/hooks/useEmptySessionCleanup'
import { TabStoreProvider, useTabStore } from '@/hooks/useTabStore'
import { cn } from '@/lib/cn'

/**
 * 切片 1: ChatLayout 整体改 claude.ai 风
 *   - 主背景 bg-claude-bg / dark:bg-claude-bgDark
 *   - 字体 Inter (globals.css 引)
 *   - 状态条 sticky 顶, 显示 session 状态 + 累计 cost/latency/tokens/tools
 *
 * 切片 2: useEmptySessionCleanup 启动时清空 session
 *
 * 切片 3: status / activeTool 从 useAgentChat 推下来给 MessageStream + InputBar
 *
 * 保留: TabBar / TabStoreProvider / BrowserViewBoundsSync / 左右分栏 / isAgentActive
 */
function ChatLayoutInner() {
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // 切片 6: ⌘K 命令面板 open state
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
  const browserViewContainerRef = useRef<HTMLDivElement | null>(null)
  const { isAgentActive, activeTabId, init: initTabs } = useTabStore()

  useDarkMode()
  useEmptySessionCleanup()

  // 启动时 init tabStore (从 settings 拉 openTabs / activeTabId)
  useEffect(() => {
    initTabs().catch(console.error)
  }, [initTabs])

  const { permission, requestPermission, notify } = useNotification()
  useEffect(() => {
    if (permission === 'default') requestPermission()
  }, [permission, requestPermission])

  // 切片 6: ⌘K / Ctrl+K 全局 hook 触发 CommandPalette toggle
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  const {
    session, messages, running, status, activeTool, stats, error,
    sendPrompt, cancel, decideGate,
  } = useAgentChat(currentId, {
    onTaskDone: (_sid, dur) => {
      if (typeof document !== 'undefined' && document.hidden) {
        notify('omni 任务完成', { body: `用时 ${(dur / 1000).toFixed(0)}s` })
      }
    },
    onGateNew: (gate) => {
      if (typeof document !== 'undefined' && document.hidden) {
        notify('需要你点头', { body: `${gate.tool_name}：${gate.summary.slice(0, 80)}` })
      }
    },
  })

  // 通用入口: 无 session 时自动 createSession + openSession 再 send.
  const universalSend = useCallback(async (prompt: string, attachments?: ChatAttachment[]) => {
    let sid = currentId
    if (!sid) {
      const s = await window.api.createSession({})
      sid = s.id
      await window.api.openSession(sid)
      setCurrentId(sid)
    }
    sendPrompt(sid, prompt, attachments)
  }, [currentId, sendPrompt])

  return (
    <div className="h-screen flex flex-col bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark font-claude">
      <TabBar />
      <div className="flex-1 flex min-h-0">
        {/* 左侧 agent 区 */}
        <div
          className={cn(
            'flex min-h-0',
            isAgentActive
              ? 'flex-1'
              : 'w-[480px] shrink-0 border-r border-claude-border dark:border-claude-borderDark',
          )}
        >
          <Sidebar
            currentId={currentId}
            onSelect={(id) => setCurrentId(id || null)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <main className="flex-1 flex flex-col min-w-0 relative pb-28">
            {currentId ? (
              <>
                <StatusBar stats={stats} status={status} sessionTitle={session?.title} />
                <MessageStream
                  messages={messages}
                  status={status}
                  activeTool={activeTool}
                  onDecideGate={decideGate}
                />
              </>
            ) : (
              <WelcomeScreen onPickPrompt={(p) => { universalSend(p).catch(console.error) }} />
            )}
            <InputBar
              sessionId={currentId}
              running={running}
              status={status}
              activeTool={activeTool}
              onSend={(p, atts) => { universalSend(p, atts).catch(console.error) }}
              onCancel={cancel}
            />
            {error && (
              <div className={cn(
                'absolute top-12 left-1/2 -translate-x-1/2 max-w-md px-4 py-2',
                'rounded-claude-md bg-claude-card dark:bg-claude-cardDark',
                'border border-claude-error/40 text-xs text-claude-error shadow-md',
              )}>
                {error}
              </div>
            )}
          </main>
        </div>

        {/* 右侧 BrowserView 占位区 (main process 在这里画 WebContentsView) */}
        {!isAgentActive && (
          <div
            ref={browserViewContainerRef}
            className="flex-1 bg-claude-bgSoft dark:bg-claude-bgSoftDark min-w-0 relative"
          >
            <TabErrorOverlay activeTabId={activeTabId} />
          </div>
        )}
      </div>
      <BrowserViewBoundsSync containerRef={browserViewContainerRef} />
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      {/* 切片 6: ⌘K 命令面板 (覆盖在最上层, Esc 关) */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        currentId={currentId}
        onSelectSession={(id) => setCurrentId(id)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
    </div>
  )
}

export function ChatLayout() {
  return (
    <TabStoreProvider>
      <ChatLayoutInner />
    </TabStoreProvider>
  )
}
