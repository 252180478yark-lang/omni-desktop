import { useState, useEffect } from 'react'
import { Sidebar } from './Sidebar'
import { WelcomeScreen } from './WelcomeScreen'
import { MessageStream } from './MessageStream'
import { InputBar } from './InputBar'
import { SettingsPanel } from './SettingsPanel'
import { useAgentChat } from '@/hooks/useAgentChat'
import { useNotification } from '@/hooks/useNotification'
import { useDarkMode } from '@/hooks/useDarkMode'

export function ChatLayout() {
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  useDarkMode()

  const { permission, requestPermission, notify } = useNotification()
  useEffect(() => {
    if (permission === 'default') requestPermission()
  }, [permission, requestPermission])

  const { session, messages, running, error, sendPrompt, cancel, decideGate } = useAgentChat(currentId, {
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

  const pickPrompt = async (prompt: string) => {
    const s = await window.api.createSession({})
    setCurrentId(s.id)
    setTimeout(() => sendPrompt(prompt), 100)
  }

  return (
    <div className="h-screen flex bg-gemini text-gemini">
      <Sidebar
        currentId={currentId}
        onSelect={(id) => setCurrentId(id || null)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <main className="flex-1 flex flex-col min-w-0 relative">
        {currentId ? (
          <>
            <header className="h-14 px-6 flex items-center border-b border-gemini shrink-0">
              <h1 className="text-sm font-medium text-gemini truncate">
                {session?.title || '加载中...'}
              </h1>
            </header>
            <MessageStream messages={messages} onDecideGate={decideGate} />
            <InputBar
              sessionId={currentId}
              running={running}
              onSend={sendPrompt}
              onCancel={cancel}
            />
          </>
        ) : (
          <WelcomeScreen onPickPrompt={pickPrompt} />
        )}
        {error && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 max-w-md px-4 py-2 rounded-lg bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
      </main>
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  )
}
