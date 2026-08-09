import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Search, Sparkles, Wrench, AlertTriangle, Info, Play, PencilLine,
  Check, ArrowLeft, Send,
} from 'lucide-react'
import { cn } from '@/lib/cn'
import { SKILL_REGISTRY, SKILL_GROUPS, type SkillDef } from '@/lib/skill-registry'
import { matchSkills, extractSkuId } from '@/lib/skill-matcher'
import { SkillInputField } from './SkillInputField'
import type { AnalyticsDimensionsResult, ChatMessage } from '@shared/types'

/**
 * 流内技能建议卡 (交互便捷性 Track 第 3 棒, 2026-06-11)
 *
 * 老板要的可视化交互长在对话消息流里 (像 HumanGateCard / RunReviewCard), 不是
 * 对话之外的弹窗 — 0.3.1 的 SkillPicker 模态已删, 此卡替代之。
 *
 * 数据流: ChatLayout.handleUserSend 命中 skill-matcher 关键词 → useAgentChat.
 * injectSkillSuggest 合成 role='skill_suggest' 消息 → MessageStream 渲本卡;
 * "/" 行内菜单也走这条链 (单元素直进 form)。2026-06-12 起 Ctrl+J / InputBar ✨ /
 * WelcomeScreen / 命令面板的「全菜单」改开 SkillToolCenter (技能与工具中心), 本卡
 * full-menu 态只剩「全部技能…」按钮一个入口。拍板回调上抛 ChatLayout:
 * onRun → resolveSkillSuggest('ran') + universalSend(prompt);
 * onDirectSend → 'sent' + universalSend(原话); onDraft → 注入 InputBar;
 * onDismiss → 'dismissed'。
 *
 * 卡片 4 态 (message 字段驱动 + 本地 view state):
 * - done: suggest_decision 非空 → 单行置灰 chip
 * - choosing: suggest_candidates 非空 → 候选技能按钮列表
 * - full-menu: candidates 空数组 或点了「全部技能…」→ 分组紧凑列表 + 搜索
 * - form: 选中技能 → 参数表单 + prompt 预览 (promptOverride 模式) + 按钮组
 *
 * 易失性约定 (同 run_review): 合成卡只活在本次会话内存, 重开会话 history 重放
 * 不含它, 卡片消失属预期行为 (不落库、不进 history-reader)。
 */

interface Props {
  message: ChatMessage
  /** agent 忙碌态 (thinking/tool_running/waiting_gate/running): 「开始执行」「直接发送」禁点 */
  busy: boolean
  onRun: (messageId: string, skillId: string, prompt: string) => void
  onDirectSend: (messageId: string) => void
  onDraft: (prompt: string) => void
  onDismiss: (messageId: string) => void
}

type View = 'choosing' | 'full-menu' | 'form'

/** form 态参数初值: required select 默认第一项 + matchSkills prefill (全菜单进的也兜底提 SKU) */
function initValues(skill: SkillDef, text: string): Record<string, string> {
  const init: Record<string, string> = {}
  for (const inp of skill.inputs) {
    if (inp.type === 'select' && inp.required && inp.options?.length) {
      init[inp.key] = inp.options[0].value
    }
  }
  if (text) {
    const m = matchSkills(text).find((x) => x.skill.id === skill.id)
    if (m) {
      Object.assign(init, m.prefill)
    } else {
      // 该 skill 不在匹配结果里 (从全菜单点进): 仍尽力提 SKU 预填
      const sku = extractSkuId(text)
      const skuInput = skill.inputs.find((i) => i.type === 'sku')
      if (sku && skuInput) init[skuInput.key] = sku
    }
  }
  return init
}

export function SkillSuggestCard({ message, busy, onRun, onDirectSend, onDraft, onDismiss }: Props) {
  const text = message.suggest_text || ''
  const candidates = useMemo(() => {
    const ids = message.suggest_candidates || []
    return ids
      .map((id) => SKILL_REGISTRY.find((s) => s.id === id))
      .filter((s): s is SkillDef => !!s)
  }, [message.suggest_candidates])

  // "/" 行内菜单路径: 单候选 + 无原话 → 直接进 form
  const singleDirect = candidates.length === 1 && !text
  const [view, setView] = useState<View>(
    candidates.length === 0 ? 'full-menu' : singleDirect ? 'form' : 'choosing',
  )
  const [picked, setPicked] = useState<SkillDef | null>(singleDirect ? candidates[0] : null)
  const [values, setValues] = useState<Record<string, string>>(
    () => (singleDirect ? initValues(candidates[0], text) : {}),
  )
  // 老板手改了 prompt 预览 → 以编辑内容为准 (接管发送, 不再卡必填); 表单变动时清掉重新生成
  const [promptOverride, setPromptOverride] = useState<string | null>(null)
  const [menuQuery, setMenuQuery] = useState('')
  // form 的「返回」目的地: 从哪个列表进来的
  const backTargetRef = useRef<View>(candidates.length > 0 ? 'choosing' : 'full-menu')

  // SKU 下拉数据: 卡 mount 拉一次; 失败 (ok:false / 空列表) 时只在重进 form 时再试一次。
  // 故意不依赖 dims, 避免持续失败时 setDims → effect → 再拉的无限循环 (仿 SkillPicker)
  const [dims, setDims] = useState<AnalyticsDimensionsResult | null>(null)
  useEffect(() => {
    if (message.suggest_decision) return
    if (dims && dims.ok && dims.skus.length > 0) return
    window.api.analytics.dimensions().then(setDims).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  // === done 态: 单行置灰 chip ===
  if (message.suggest_decision) {
    const ranSkill = message.suggest_ran_skill
      ? SKILL_REGISTRY.find((s) => s.id === message.suggest_ran_skill)
      : null
    const label = message.suggest_decision === 'ran'
      ? `已执行 ${ranSkill ? (ranSkill.kind === 'skill' ? `/${ranSkill.id}` : ranSkill.id) : '技能'}`
      : message.suggest_decision === 'sent'
        ? '已直接发送'
        : '已取消'
    return (
      <div
        data-suggest-id={message.id}
        className={cn(
          'self-start ml-11 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px]',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'border border-claude-borderSoft dark:border-claude-borderSoftDark',
          'text-claude-textWeak dark:text-claude-textWeakDark',
        )}
      >
        <Check className="w-2.5 h-2.5" strokeWidth={3} />
        <span>{label}</span>
      </div>
    )
  }

  const pickSkill = (s: SkillDef) => {
    backTargetRef.current = view === 'full-menu' ? 'full-menu' : 'choosing'
    setPicked(s)
    setValues(initValues(s, text))
    setPromptOverride(null)
    setView('form')
  }

  const setValue = (key: string, v: string) => {
    setValues((prev) => ({ ...prev, [key]: v }))
    setPromptOverride(null)
  }

  // 底行文字小按钮共用样式
  const textBtnCls = cn(
    'text-[11px] hover:underline transition-colors',
    'text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark',
  )

  /** 「直接发送原话」: busy 时禁点 (发送会打断当前运行) */
  const DirectSendBtn = () => (
    text ? (
      <button
        type="button"
        disabled={busy}
        title={busy ? '等当前任务跑完（发送会打断运行）' : '不走技能，原话直接发给 Claude'}
        onClick={() => onDirectSend(message.id)}
        className={cn(textBtnCls, busy && 'opacity-50 cursor-not-allowed hover:no-underline')}
      >
        直接发送原话
      </button>
    ) : null
  )

  // form 态但没选中技能 (理论不可达) → 当全菜单渲, 不在 render 期 setState
  const effView: View = view === 'form' && !picked ? 'full-menu' : view

  // === choosing 态: 候选技能列表 ===
  if (effView === 'choosing') {
    return (
      <CardShell id={message.id}>
        <div className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
          想用技能跑这条吗？
        </div>
        {text && (
          <div className="mt-1 text-xs text-claude-textSoft dark:text-claude-textSoftDark italic truncate">
            “{text.slice(0, 80)}{text.length > 80 ? '…' : ''}”
          </div>
        )}
        <div className="mt-2 flex flex-col gap-1">
          {candidates.map((s) => (
            <SkillRowButton key={s.id} skill={s} onClick={() => pickSkill(s)} />
          ))}
        </div>
        <div className="mt-2 flex items-center gap-3">
          <DirectSendBtn />
          <button type="button" onClick={() => setView('full-menu')} className={textBtnCls}>
            全部技能…
          </button>
          <button type="button" onClick={() => onDismiss(message.id)} className={textBtnCls}>
            算了
          </button>
        </div>
      </CardShell>
    )
  }

  // === full-menu 态: 分组紧凑列表 + 搜索 ===
  if (effView === 'full-menu') {
    const q = menuQuery.trim().toLowerCase()
    const filtered = q
      ? SKILL_REGISTRY.filter((s) =>
          `${s.name} ${s.desc} ${s.triggers.join(' ')}`.toLowerCase().includes(q))
      : SKILL_REGISTRY
    return (
      <CardShell id={message.id}>
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-claude-accent dark:text-claude-accentDark" />
          <span className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
            技能菜单 — 选一个，填参数直接跑
          </span>
        </div>
        <div className={cn(
          'mt-2 flex items-center gap-2 px-2 py-1.5 rounded-claude-sm',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
        )}>
          <Search className="w-3.5 h-3.5 text-claude-textWeak dark:text-claude-textWeakDark shrink-0" />
          <input
            value={menuQuery}
            onChange={(e) => setMenuQuery(e.target.value)}
            placeholder="搜技能…"
            className={cn(
              'flex-1 min-w-0 bg-transparent border-0 focus:outline-none text-xs',
              'text-claude-text dark:text-claude-textDark',
              'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
            )}
          />
        </div>
        <div className="mt-1 max-h-72 overflow-y-auto">
          {filtered.length === 0 && (
            <div className="px-2 py-4 text-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
              没找到匹配技能
            </div>
          )}
          {SKILL_GROUPS.map((group) => {
            const items = filtered.filter((s) => s.group === group)
            if (items.length === 0) return null
            return (
              <div key={group}>
                <div className="px-1 pt-2 pb-1 text-[10px] font-medium tracking-wide text-claude-textWeak dark:text-claude-textWeakDark">
                  {group}
                </div>
                <div className="flex flex-col gap-0.5">
                  {items.map((s) => (
                    <SkillRowButton key={s.id} skill={s} compact onClick={() => pickSkill(s)} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
        <div className="mt-2 flex items-center gap-3">
          {candidates.length > 0 && (
            <button type="button" onClick={() => setView('choosing')} className={textBtnCls}>
              返回
            </button>
          )}
          <DirectSendBtn />
          <button type="button" onClick={() => onDismiss(message.id)} className={textBtnCls}>
            算了
          </button>
        </div>
      </CardShell>
    )
  }

  // === form 态: 参数表单 + prompt 预览 + 按钮组 ===
  if (!picked) return null  // effView 守卫已兜住, 这里纯做 TS 收窄
  const generatedPrompt = picked.buildPrompt(values)
  const finalPrompt = (promptOverride ?? generatedPrompt).trim()
  // 老板手改了 prompt 预览 = 接管发送内容, 不再卡表单必填 (SKU 列表拉不到时的逃生口)
  const missingRequired = promptOverride != null ? [] : picked.inputs.filter(
    (i) => i.required && !(values[i.key] || '').trim(),
  )
  const canRun = !busy && missingRequired.length === 0 && finalPrompt.length > 0
  const canDraft = finalPrompt.length > 0

  return (
    <CardShell id={message.id}>
      <div className="flex items-center gap-2">
        {picked.kind === 'skill'
          ? <Sparkles className="w-3.5 h-3.5 shrink-0 text-claude-accent dark:text-claude-accentDark" />
          : <Wrench className="w-3.5 h-3.5 shrink-0 text-claude-accent dark:text-claude-accentDark" />}
        <span className="text-sm font-medium text-claude-text dark:text-claude-textDark">{picked.name}</span>
        <span className={cn(
          'px-1.5 py-0.5 rounded text-[10px] font-mono',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'text-claude-textWeak dark:text-claude-textWeakDark',
        )}>
          {picked.kind === 'skill' ? `/${picked.id}` : picked.id}
        </span>
      </div>
      <p className="mt-1 text-xs text-claude-textSoft dark:text-claude-textSoftDark">{picked.desc}</p>

      {/* tools 透明化 (2026-06-12): 这个 skill 串哪些 MCP tool, chip 点开技能与工具中心定位 */}
      {picked.tools && picked.tools.length > 0 && (
        <div className="mt-1.5 flex items-center gap-1 flex-wrap">
          <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark shrink-0">
            串 {picked.tools.length} 个工具：
          </span>
          {picked.tools.map((tool) => (
            <button
              key={tool}
              type="button"
              title={`在技能与工具中心看 ${tool}（可单独执行）`}
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-tool-catalog', { detail: { tool } }))
              }}
              className={cn(
                'px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors',
                'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                'text-claude-textSoft dark:text-claude-textSoftDark',
                'hover:text-claude-accent dark:hover:text-claude-accentDark',
                'hover:border-claude-accent dark:hover:border-claude-accentDark',
              )}
            >
              {tool}
            </button>
          ))}
        </div>
      )}

      {picked.costWarning && (
        <div className={cn(
          'flex items-start gap-2 px-2.5 py-1.5 mt-2 rounded-claude-sm text-xs',
          'bg-claude-warning/10 border border-claude-warning/40 text-claude-warning',
        )}>
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{picked.costWarning}</span>
        </div>
      )}
      {picked.stepNote && (
        <div className={cn(
          'flex items-start gap-2 px-2.5 py-1.5 mt-2 rounded-claude-sm text-xs',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
          'text-claude-textSoft dark:text-claude-textSoftDark',
        )}>
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{picked.stepNote}</span>
        </div>
      )}

      {picked.inputs.length > 0 && (
        <div className="space-y-2.5 mt-3">
          {picked.inputs.map((inp) => (
            <SkillInputField
              key={`${picked.id}:${inp.key}`}
              def={inp}
              value={values[inp.key] ?? ''}
              dims={dims}
              onChange={(v) => setValue(inp.key, v)}
            />
          ))}
        </div>
      )}

      {/* prompt 预览 (等宽小字可编辑, 编辑后以 textarea 内容为准) */}
      <div className="mt-3">
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs font-medium text-claude-textSoft dark:text-claude-textSoftDark">
            将发送的 prompt（可直接改）
          </label>
          {promptOverride !== null && (
            <button
              type="button"
              onClick={() => setPromptOverride(null)}
              className="text-[10px] text-claude-accent dark:text-claude-accentDark hover:underline"
            >
              还原自动生成
            </button>
          )}
        </div>
        <textarea
          value={promptOverride ?? generatedPrompt}
          onChange={(e) => setPromptOverride(e.target.value)}
          rows={3}
          className={cn(
            'w-full px-2.5 py-2 rounded-claude-sm font-mono text-xs resize-y',
            'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
            'border border-claude-border dark:border-claude-borderDark',
            'text-claude-text dark:text-claude-textDark',
            'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
          )}
        />
      </div>

      {/* busy / 必填提示行 */}
      {(busy || missingRequired.length > 0) && (
        <div className="mt-1 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
          {busy
            ? '当前有任务在跑，执行会打断它（可先「填入输入框」等会儿发）'
            : `还差必填项：${missingRequired.map((i) => i.label).join('、')}`}
        </div>
      )}

      <div className="mt-2 flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => { if (canRun) onRun(message.id, picked.id, finalPrompt) }}
          disabled={!canRun}
          title={busy ? '等当前任务跑完（执行会打断运行）' : undefined}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-xs transition-all',
            canRun
              ? 'bg-claude-accent dark:bg-claude-accentDark text-white shadow-md hover:opacity-90'
              : 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textWeak cursor-not-allowed',
          )}
        >
          <Play className="w-3 h-3" />
          开始执行
        </button>
        <button
          type="button"
          onClick={() => { if (canDraft) onDraft(finalPrompt) }}
          disabled={!canDraft}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-xs transition-colors',
            'border border-claude-border dark:border-claude-borderDark',
            canDraft
              ? 'text-claude-text dark:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark'
              : 'text-claude-textWeak cursor-not-allowed',
          )}
        >
          <PencilLine className="w-3 h-3" />
          填入输入框
        </button>
        <button
          type="button"
          onClick={() => setView(backTargetRef.current)}
          className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-xs transition-colors',
            'border border-claude-border dark:border-claude-borderDark',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
          )}
        >
          <ArrowLeft className="w-3 h-3" />
          返回
        </button>
        {text && (
          <button
            type="button"
            disabled={busy}
            title={busy ? '等当前任务跑完（发送会打断运行）' : '不走技能，原话直接发给 Claude'}
            onClick={() => onDirectSend(message.id)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-xs transition-colors',
              'border border-claude-border dark:border-claude-borderDark',
              busy
                ? 'text-claude-textWeak cursor-not-allowed'
                : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
            )}
          >
            <Send className="w-3 h-3" />
            直接发送原话
          </button>
        )}
      </div>
    </CardShell>
  )
}

/** 流内窄卡外壳 (样式参照 RunReviewCard: bg-claude-card border 圆角低调横卡) */
function CardShell({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div
      data-suggest-id={id}
      className={cn(
        'self-start ml-11 w-full max-w-2xl rounded-claude-md px-3 py-2.5',
        'bg-claude-card dark:bg-claude-cardDark',
        'border border-claude-border dark:border-claude-borderDark',
      )}
    >
      {children}
    </div>
  )
}

/** 候选/菜单里的单行技能按钮: 图标 + name + desc 一句 + costWarning 黄点 */
function SkillRowButton({ skill, compact, onClick }: {
  skill: SkillDef
  compact?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full flex items-start gap-2 text-left rounded-claude-sm transition-colors',
        compact ? 'px-2 py-1' : 'px-2.5 py-1.5 border border-claude-borderSoft dark:border-claude-borderSoftDark',
        'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
      )}
    >
      {skill.kind === 'skill'
        ? <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-claude-textSoft dark:text-claude-textSoftDark" />
        : <Wrench className="w-3.5 h-3.5 shrink-0 mt-0.5 text-claude-textSoft dark:text-claude-textSoftDark" />}
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-claude-text dark:text-claude-textDark">{skill.name}</span>
          {skill.costWarning && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-claude-warning shrink-0"
              title={skill.costWarning}
            />
          )}
        </span>
        <span className="block text-[11px] text-claude-textSoft dark:text-claude-textSoftDark truncate">
          {skill.desc}
        </span>
      </span>
    </button>
  )
}
