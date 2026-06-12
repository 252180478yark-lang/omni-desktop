import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Sidebar } from './Sidebar'
import { WelcomeScreen } from './WelcomeScreen'
import { MessageStream } from './MessageStream'
import { StatusBar } from './StatusBar'
import { InputBar } from './InputBar'
import { SettingsPanel } from './SettingsPanel'
import { BugLibraryModal } from './BugLibraryModal'
import { PlatformLoginModal } from './PlatformLoginModal'
import { SkillToolCenter } from './SkillToolCenter'
import { AnalysisView } from './AnalysisView'
import { TabBar } from './TabBar'
import { BrowserViewBoundsSync } from './BrowserViewBoundsSync'
import { TabErrorOverlay } from './TabErrorOverlay'
import { CommandPalette } from './CommandPalette'
import type { ChatAttachment, MessageRatingCategory } from '@shared/types'
import { matchSkills } from '@/lib/skill-matcher'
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
  // 技能建议卡「填入输入框」: nonce 时间戳保证同文案重复注入也触发 InputBar 的 useEffect
  const [draftInject, setDraftInject] = useState<{ text: string; nonce: number } | null>(null)
  // Bug 记忆库 phase A+ (2026-05-28): Bug 库 modal open state
  const [bugLibraryOpen, setBugLibraryOpen] = useState(false)
  // 平台登录面板 (2026-06-03): 云图/罗盘/抖店 cookie 状态 + 扫码登录
  const [platformLoginOpen, setPlatformLoginOpen] = useState(false)
  // 技能与工具中心 (2026-06-12, ✨ 全菜单 + 🧰 工具全集整合): Sidebar 🧰 / ✨ 全菜单 /
  // Ctrl+J / skill 卡片 tools chip 共用一个面板, view 决定默认定位 (业务域 / 全部工具组)
  const [centerOpen, setCenterOpen] = useState(false)
  const [centerView, setCenterView] = useState<'skills' | 'catalog'>('skills')
  const [centerInitialTool, setCenterInitialTool] = useState<string | null>(null)
  // 原生分析界面 MVP (蓝图 §6, 2026-06-02): 分析视图覆盖主区 state
  const [analysisOpen, setAnalysisOpen] = useState(false)
  // 主大脑模型/effort (2026-06-12): StatusBar 徽标用; 设置面板关掉后重读 (可能刚改过)
  const [brain, setBrain] = useState<{ model: string | null; effort: string | null }>({ model: null, effort: null })
  useEffect(() => {
    if (settingsOpen) return
    window.api.getSettings()
      .then((s) => setBrain({ model: s.claudeModel || null, effort: s.claudeEffort || null }))
      .catch(() => undefined)
  }, [settingsOpen])
  const browserViewContainerRef = useRef<HTMLDivElement | null>(null)
  const { isAgentActive, activeTabId, init: initTabs, switchTab } = useTabStore()

  // 原生分析界面 MVP: 打开分析时先切回 Agent (隐藏 BrowserView), 让分析视图独占主区.
  const openAnalysis = useCallback(() => {
    switchTab(null)
    setAnalysisOpen(true)
  }, [switchTab])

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

  const {
    session, messages, running, status, activeTool, stats, error,
    sendPrompt, cancel, decideGate, resolveRunReview,
    injectSkillSuggest, resolveSkillSuggest,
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

  // agent 忙碌态统一口径 (与 InputBar.isBusy 对齐: 含 waiting_gate + running) —
  // SkillSuggestCard「开始执行」与 RunReviewCard 按钮共用, 防一键掐掉正在等 Human Gate 审批的运行
  const agentBusy = status === 'thinking' || status === 'tool_running' || status === 'waiting_gate' || running

  // 无 session 时自动 createSession + openSession (universalSend / 技能建议卡注入共用)
  const ensureSession = useCallback(async (): Promise<string> => {
    if (currentId) return currentId
    const s = await window.api.createSession({})
    await window.api.openSession(s.id)
    setCurrentId(s.id)
    return s.id
  }, [currentId])

  // 通用发送入口: 不做技能拦截 (WelcomeScreen 建议卡 / RunReviewCard 继续重来 /
  // 技能建议卡回调 都直走这里, 防拦截循环)
  const universalSend = useCallback(async (prompt: string, attachments?: ChatAttachment[]) => {
    const sid = await ensureSession()
    sendPrompt(sid, prompt, attachments)
  }, [ensureSession, sendPrompt])

  // InputBar 专属发送入口 (流内技能交互): 关键词命中 → 只插建议卡不发送; 没命中 → 直发。
  // 仅 InputBar.onSend 走它 — 其他入口都直走 universalSend, 防"继续/重来"被反复拦截。
  const handleUserSend = useCallback(async (text: string, attachments?: ChatAttachment[]) => {
    const matches = matchSkills(text)
    if (matches.length > 0) {
      await ensureSession()
      injectSkillSuggest({ text, candidates: matches.map((m) => m.skill.id), attachments })
      return
    }
    await universalSend(text, attachments)
  }, [ensureSession, injectSkillSuggest, universalSend])

  // ✨ 全菜单 (Ctrl+J / InputBar ✨ / WelcomeScreen 主按钮 / 命令面板共用入口):
  // 2026-06-12 起改开技能与工具中心 (业务域视图) — 不再注入流内全菜单卡;
  // 流内关键词候选卡 (handleUserSend 命中 triggers) 保持不动, 那是对话上下文里的建议
  const openSkillMenu = useCallback(() => {
    setCommandPaletteOpen(false)  // 互斥: 开中心前关命令面板
    setCenterInitialTool(null)
    setCenterView('skills')
    setCenterOpen(true)
  }, [])

  // InputBar "/" 行内菜单确认: 单候选卡 (SkillSuggestCard 检测单候选+无原话直进 form 态)
  const handlePickSlash = useCallback(async (skillId: string) => {
    await ensureSession()
    injectSkillSuggest({ text: '', candidates: [skillId] })
  }, [ensureSession, injectSkillSuggest])

  // 技能建议卡 4 个拍板回调 (MessageStream 透传给 SkillSuggestCard)
  const onSkillSuggest = useMemo(() => ({
    run: (id: string, skillId: string, prompt: string) => {
      const card = messages.find((m) => m.id === id && m.role === 'skill_suggest')
      resolveSkillSuggest(id, 'ran', skillId)
      universalSend(prompt, card?.suggest_attachments).catch(console.error)
    },
    direct: (id: string) => {
      const card = messages.find((m) => m.id === id && m.role === 'skill_suggest')
      resolveSkillSuggest(id, 'sent')
      if (card?.suggest_text) {
        universalSend(card.suggest_text, card.suggest_attachments).catch(console.error)
      }
    },
    draft: (prompt: string) => setDraftInject({ text: prompt, nonce: Date.now() }),
    dismiss: (id: string) => resolveSkillSuggest(id, 'dismissed'),
  }), [messages, resolveSkillSuggest, universalSend])

  // 技能与工具中心: skill 卡片 tools chip 经 CustomEvent 跳转 (SkillSuggestCard 嵌得深,
  // 全局事件比层层 prop 透传简单可靠; Sidebar 按钮走普通 prop) — 定位到全部工具组对应工具
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ tool?: string }>).detail
      setCenterInitialTool(detail?.tool || null)
      setCenterView('catalog')
      setCenterOpen(true)
    }
    window.addEventListener('open-tool-catalog', handler)
    return () => window.removeEventListener('open-tool-catalog', handler)
  }, [])

  // 切片 6: ⌘K / Ctrl+K 全局 hook 触发 CommandPalette toggle;
  // Ctrl/Cmd+J 在消息流里插全菜单技能卡 (0.3.1 模态已删, 改流内)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandPaletteOpen((open) => !open)
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        openSkillMenu()  // 内部先关 CommandPalette (互斥保留)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [openSkillMenu])

  // 执行结果满意度闭环 (run_review 卡拍板): 评分入反馈飞轮 + 按需自动发下一句.
  // 评分失败不阻断主流程 (try/catch 吞错) — 卡片体验优先, 飞轮数据尽力而为.
  const handleRunReview = useCallback((
    reviewId: string,
    decision: 'continue' | 'finish' | 'regen',
    payload?: { category?: string; note?: string },
  ) => {
    const review = messages.find((m) => m.id === reviewId && m.role === 'run_review')
    const targetId = review?.review_target_id
    const target = targetId ? messages.find((m) => m.id === targetId) : undefined
    const rate = async (rating: 'good' | 'bad') => {
      if (!currentId || !targetId) return
      try {
        await window.api.rateMessage({
          session_id: currentId,
          message_id: targetId,
          rating,
          category: (payload?.category || undefined) as MessageRatingCategory | undefined,
          note: payload?.note?.trim() || undefined,
          message_text_snapshot: (target?.text || '').slice(0, 4096),
          client: 'desktop',
        })
      } catch { /* 评分失败不影响继续/重跑 */ }
    }
    if (decision === 'continue') {
      rate('good').catch(() => undefined)
      resolveRunReview(reviewId, 'continue')
      universalSend('继续').catch(console.error)
    } else if (decision === 'finish') {
      rate('good').catch(() => undefined)
      resolveRunReview(reviewId, 'finish')
    } else {
      rate('bad').catch(() => undefined)
      resolveRunReview(reviewId, 'regen')
      const note = payload?.note?.trim()
      universalSend(note ? `重来，这次注意：${note}` : '重来').catch(console.error)
    }
  }, [messages, currentId, resolveRunReview, universalSend])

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
            onSelect={(id) => { setAnalysisOpen(false); setCurrentId(id || null) }}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenBugLibrary={() => setBugLibraryOpen(true)}
            onOpenAnalysis={openAnalysis}
            analysisActive={analysisOpen}
            onOpenPlatformLogin={() => setPlatformLoginOpen(true)}
            onOpenToolCatalog={() => { setCenterInitialTool(null); setCenterView('catalog'); setCenterOpen(true) }}
          />
          {/* 原生分析界面 MVP (蓝图 §6): analysisOpen 时覆盖主区, 点 X / 选对话回聊天 */}
          {analysisOpen ? (
            <main className="flex-1 flex flex-col min-w-0 relative">
              <AnalysisView onClose={() => setAnalysisOpen(false)} />
            </main>
          ) : (
          <main className="flex-1 flex flex-col min-w-0 relative pb-28">
            {currentId ? (
              <>
                <StatusBar
                  stats={stats}
                  status={status}
                  sessionTitle={session?.title}
                  brainModel={brain.model}
                  brainEffort={brain.effort}
                  onOpenSettings={() => setSettingsOpen(true)}
                />
                <MessageStream
                  messages={messages}
                  status={status}
                  activeTool={activeTool}
                  onDecideGate={decideGate}
                  onRunReview={handleRunReview}
                  reviewBusy={agentBusy}
                  onSkillSuggest={onSkillSuggest}
                />
              </>
            ) : (
              <WelcomeScreen
                onPickPrompt={(p) => { universalSend(p).catch(console.error) }}
                onOpenSkillMenu={openSkillMenu}
              />
            )}
            <InputBar
              sessionId={currentId}
              running={running}
              status={status}
              activeTool={activeTool}
              onSend={(p, atts) => { handleUserSend(p, atts).catch(console.error) }}
              onCancel={cancel}
              onOpenSkillMenu={openSkillMenu}
              onPickSlash={(skillId) => { handlePickSlash(skillId).catch(console.error) }}
              draftInject={draftInject}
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
          )}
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
      {/* Bug 记忆库 phase A+ (2026-05-28): 全屏 modal */}
      <BugLibraryModal open={bugLibraryOpen} onClose={() => setBugLibraryOpen(false)} />
      {/* 平台登录面板 (2026-06-03): 云图/罗盘/抖店扫码 + cookie 状态 */}
      <PlatformLoginModal open={platformLoginOpen} onClose={() => setPlatformLoginOpen(false)} />
      {/* 技能与工具中心 (2026-06-12): 业务域分组 19 条 registry + 全部工具 catalog 单面板 */}
      <SkillToolCenter
        open={centerOpen}
        onClose={() => setCenterOpen(false)}
        initialView={centerView}
        initialTool={centerInitialTool}
        onSendToChat={(prompt) => {
          setCenterOpen(false)
          universalSend(prompt).catch(console.error)
        }}
      />
      {/* 切片 6: ⌘K 命令面板 (覆盖在最上层, Esc 关) */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        currentId={currentId}
        onSelectSession={(id) => setCurrentId(id)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSkillMenu={openSkillMenu}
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
