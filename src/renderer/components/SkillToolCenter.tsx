import { useEffect, useMemo, useRef, useState } from 'react'
import {
  X, RefreshCw, Search, Lock, Loader2, Copy, Check, Play, Wrench, Sparkles,
  ChevronDown, ChevronRight, AlertTriangle, Info, Send,
} from 'lucide-react'
import type { AnalyticsDimensionsResult, ToolCatalogEntry } from '@shared/types'
import { cn } from '@/lib/cn'
import { SKILL_REGISTRY, type SkillDef } from '@/lib/skill-registry'
import { TOOL_META, DOMAIN_ORDER } from '@/lib/tool-meta'
import { SkillInputField } from './SkillInputField'
import { ToolFeedback } from './ToolFeedback'

/**
 * 技能与工具中心 (2026-06 全工具升级一等技能条目)
 *
 * 老板要求: 不再有二等的「全部工具」区 — catalog 81 个 MCP tool 按 tool-meta
 * (老板审定稿) 全部分进业务域, 每条中文名 + 中文说明常显, 跟技能平起平坐;
 * 「多步 SOP」(编排技能, 显著标明由哪几个工具组合) vs 「单步」(单独工具, 表单直跑);
 * 每个能力在菜单里只出现一次 (去重见 FACADE_IDS)。
 *
 * 左栏统一业务域分组 (DOMAIN_ORDER 11 域, 没映射的工具进「其他」), 每域内:
 *   1. 多步 SOP 置顶 — registry kind:'skill' 条目, 紫 badge「多步 SOP」
 *   2. 单步条目 — catalog 工具 (TOOL_META.zh 中文名, 蓝 badge「单步」, 🔒=需审批)
 *      + 单工具「门面」registry 条目 (见下), 按 TOOL_META 声明顺序排
 *
 * 去重 (每个能力只出现一次):
 *   - registry 条目 tools 数组只含 1 个工具且 id === 工具名 (generate_audience_portrait /
 *     generate_director_brief) → 作为该工具的「门面」, 对应 catalog 条目隐藏;
 *     点开走 registry 表单发送到对话 (chat 自动找最近人群/画像, 比裸调方便)
 *   - 原 8 个快捷条目里 6 个 (cost-query 三合一 / 问数 / 经营分析 / 诊断官 /
 *     月度成本 / 落库) 已从 registry 删除 — 能力由 catalog 单步条目承担, 避免双入口
 *
 * 右栏按选中类型分流:
 *   - registry 条目 → 参数表单 (SkillInputField) + 可编辑 prompt 预览 + 「发送到
 *     对话」→ onSendToChat(prompt); SOP 条目 desc 下显著标「由 N 个工具组合」chips
 *     (→ 连接, 点击跳对应单步条目)
 *   - catalog 工具 → 自动表单 + 直调 KE + 结果 + ToolFeedback
 *
 * 入口 (ChatLayout):
 *   - Sidebar 🧰 / ✨ 全菜单 / Ctrl+J / WelcomeScreen / 命令面板 → 顶部
 *     (统一分组后 'skills'/'catalog' 两个 initialView 不再有别, 留参兼容)
 *   - 'open-tool-catalog' CustomEvent (skill chips) → initialTool 定位对应条目
 *     (门面工具定位到 registry 行, 其余定位 catalog 行)
 * 流内关键词候选卡 (SkillSuggestCard) 保持不动 — 那是对话上下文里的建议, 不属于菜单。
 *
 * 数据流: window.api.getToolCatalog() → KE GET /api/v1/mcp/catalog/tools (打开时
 * 拉一次, 「刷新」重拉); 执行 window.api.execTool() → POST catalog/exec (main 侧
 * 420s 超时, LLM 长工具最长 ~6 分钟). 非 2xx body 透传, 前端红底显 error+hint.
 */

interface Props {
  open: boolean
  onClose: () => void
  /** 入口区分留参兼容 (统一分组后两个入口都落在顶部) */
  initialView: 'skills' | 'catalog'
  /** skill chips / 'open-tool-catalog' 跳转: 打开即定位到对应条目 (门面→registry 行) */
  initialTool?: string | null
  /** registry 条目「发送到对话」: ChatLayout 关面板 + universalSend(prompt) */
  onSendToChat: (prompt: string) => void
}

type Selection =
  | { type: 'skill'; id: string }
  | { type: 'tool'; name: string }
  | null

/** registry 业务域 (无 emoji 旧值) → tool-meta DOMAIN_ORDER 统一域 */
const REGISTRY_DOMAIN_MAP: Record<string, string> = {
  '卖点与内容': '📦 卖点与内容',
  '人群': '👥 人群',
  '出片': '🎬 出片',
  '成本与利润': '💰 成本与利润',
  '数据分析': '📊 数据分析',
  '竞品调研': '🔍 竞品调研',
  '店铺': '🏪 店铺与SKU',
}

/**
 * 单工具「门面」: registry 条目 tools 数组只含 1 个工具且 id === 工具名 →
 * 该条目就是这个工具的一等入口 (表单发送到对话), 对应 catalog 条目隐藏。
 * 当前命中 generate_audience_portrait / generate_director_brief 两条。
 */
const FACADE_IDS = new Set(
  SKILL_REGISTRY.filter((s) => s.tools?.length === 1 && s.tools[0] === s.id).map((s) => s.id),
)

/** TOOL_META 声明顺序 = 域内单步条目排序 (老板审定稿顺序); 没映射的排末尾 */
const META_ORDER = new Map(Object.keys(TOOL_META).map((k, i) => [k, i]))

/** 没映射的新工具中文名回退: description 首句截 ≤16 字 (空 description 退 name) */
function zhNameOf(t: ToolCatalogEntry): string {
  const meta = TOOL_META[t.name]
  if (meta) return meta.zh
  const first = (t.description || '').split('\n')[0].split(/[。.!?！？;；]/)[0].trim()
  return first ? first.slice(0, 16) : t.name
}

/** 域内单步条目: catalog 工具行 / 单工具门面行 (registry 表单) */
type SingleRow =
  | { type: 'tool'; tool: ToolCatalogEntry; zh: string }
  | { type: 'facade'; skill: SkillDef; lock: boolean }

interface UnifiedGroup {
  domain: string
  /** 多步 SOP (registry kind:'skill', 置顶) */
  sops: SkillDef[]
  /** 单步条目 (按 TOOL_META 声明顺序) */
  singles: SingleRow[]
}

type FieldKind = 'string' | 'textarea' | 'number' | 'boolean' | 'json'

/* eslint-disable @typescript-eslint/no-explicit-any */
function fieldKind(key: string, schema: any): FieldKind {
  const t = schema?.type
  if (t === 'boolean') return 'boolean'
  if (t === 'integer' || t === 'number') return 'number'
  if (t === 'string') {
    const desc = String(schema?.description || '')
    const dflt = typeof schema?.default === 'string' ? schema.default : ''
    // context / markdown 类长文本参数 (kb_context / extra_context / *_md) 或超长默认值 → 多行
    if (/context|markdown|\bmd\b|_md/i.test(`${key} ${desc}`) || dflt.length > 80) return 'textarea'
    return 'string'
  }
  // anyOf / array / object / 缺 type 的复杂参数 → JSON textarea
  return 'json'
}

/** catalog 表单初值: default 预填 (boolean 转 'true'/'false', json 类 stringify) */
function initToolValues(tool: ToolCatalogEntry): Record<string, string> {
  const out: Record<string, string> = {}
  const props = tool.input_schema?.properties || {}
  for (const [key, schema] of Object.entries(props)) {
    const s = schema as any
    if (s?.default === undefined || s?.default === null) continue
    const kind = fieldKind(key, s)
    if (kind === 'boolean') out[key] = s.default ? 'true' : 'false'
    else if (kind === 'json') {
      try { out[key] = JSON.stringify(s.default) } catch { /* 留空 */ }
    } else out[key] = String(s.default)
  }
  return out
}

/** 结果对象里挖 markdown: result 本身是 string, 或 result 下第一个 *_md string 字段 */
function extractMarkdown(data: Record<string, unknown> | null): string | null {
  if (!data) return null
  const r = (data as any).result
  if (typeof r === 'string') return r
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
      if (k.endsWith('_md') && typeof v === 'string') return v
    }
  }
  return null
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** registry 条目表单初值: required select 默认第一项 (同 SkillSuggestCard.initValues 无原话版) */
function initSkillValues(skill: SkillDef): Record<string, string> {
  const init: Record<string, string> = {}
  for (const inp of skill.inputs) {
    if (inp.type === 'select' && inp.required && inp.options?.length) {
      init[inp.key] = inp.options[0].value
    }
  }
  return init
}

/** kind badge: 紫底「多步 SOP」(编排技能) / 蓝底「单步」(单独工具, 表单直跑) */
function KindBadge({ kind }: { kind: 'skill' | 'tool' }) {
  return kind === 'skill' ? (
    <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-500/15 text-purple-700 dark:text-purple-300">
      多步 SOP
    </span>
  ) : (
    <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-500/15 text-blue-700 dark:text-blue-300">
      单步
    </span>
  )
}

export function SkillToolCenter({ open, onClose, initialView, initialTool, onSendToChat }: Props) {
  const [tools, setTools] = useState<ToolCatalogEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [selection, setSelection] = useState<Selection>(null)

  // catalog 工具表单 + 执行态 (选中工具变更时重置)
  const [toolValues, setToolValues] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<Record<string, unknown> | null>(null)
  const [copied, setCopied] = useState(false)
  // 关闭/切工具后晚到的执行结果丢弃 (420s 长工具期间老板可能换了选中)
  const runSeqRef = useRef(0)

  // registry 条目表单态 (SkillSuggestCard form 态的面板内简版)
  const [skillValues, setSkillValues] = useState<Record<string, string>>({})
  // 老板手改了 prompt 预览 → 以编辑内容为准 (接管发送, 不再卡必填); 表单变动时清掉
  const [promptOverride, setPromptOverride] = useState<string | null>(null)
  // SKU 下拉数据: 选中带 sku 输入的条目时拉一次; 失败时下次选中再试 (仿 SkillSuggestCard)
  const [dims, setDims] = useState<AnalyticsDimensionsResult | null>(null)

  const leftListRef = useRef<HTMLDivElement | null>(null)

  const refresh = async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const resp = await window.api.getToolCatalog()
      if (resp.ok && resp.tools) {
        setTools(resp.tools)
      } else {
        setLoadError(`${resp.error || 'unknown'}${resp.detail ? ` — ${resp.detail}` : ''}`)
      }
    } catch (e) {
      setLoadError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  // 打开时拉一次 (已有缓存不重拉, 「刷新」按钮可强制)
  useEffect(() => {
    if (!open) return
    if (tools === null && !loading) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 打开时按入口定位: initialTool → 选中对应条目 (门面工具选 registry 行) + 展开
  // 所在域; 无 initialTool → 顶部 ('skills'/'catalog' 统一分组后不再有别)
  useEffect(() => {
    if (!open) return
    setQuery('')
    if (initialTool) {
      const isFacade = FACADE_IDS.has(initialTool)
      setSelection(isFacade ? { type: 'skill', id: initialTool } : { type: 'tool', name: initialTool })
      const domain = TOOL_META[initialTool]?.domain || '其他'
      setCollapsed((p) => ({ ...p, [`d:${domain}`]: false }))
    } else {
      setSelection(null)
    }
    requestAnimationFrame(() => {
      if (initialTool) {
        const prefix = FACADE_IDS.has(initialTool) ? 'skill' : 'tool'
        leftListRef.current
          ?.querySelector(`[data-row="${prefix}:${CSS.escape(initialTool)}"]`)
          ?.scrollIntoView({ block: 'center' })
      } else {
        leftListRef.current?.scrollTo({ top: 0 })
      }
    })
  }, [open, initialTool, initialView])

  const selectedTool = useMemo(
    () => (selection?.type === 'tool' ? tools?.find((t) => t.name === selection.name) || null : null),
    [tools, selection],
  )
  const selectedSkill = useMemo(
    () => (selection?.type === 'skill' ? SKILL_REGISTRY.find((s) => s.id === selection.id) || null : null),
    [selection],
  )

  // 选中 catalog 工具变化 → 重置工具表单/结果
  useEffect(() => {
    setToolValues(selectedTool ? initToolValues(selectedTool) : {})
    setFieldErrors({})
    setResult(null)
    setCopied(false)
  }, [selectedTool])

  // 选中 registry 条目变化 → 重置参数表单 + prompt 覆写
  useEffect(() => {
    setSkillValues(selectedSkill ? initSkillValues(selectedSkill) : {})
    setPromptOverride(null)
  }, [selectedSkill])

  // SKU 下拉: 选中带 sku 输入的条目且还没拉到有效列表时拉 (失败不死循环: 仅选中变化时重试)
  useEffect(() => {
    if (!open || !selectedSkill) return
    if (!selectedSkill.inputs.some((i) => i.type === 'sku')) return
    if (dims && dims.ok && dims.skus.length > 0) return
    window.api.analytics.dimensions().then(setDims).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedSkill])

  // 左栏数据: 统一业务域分组 — registry SOP 置顶 + 单步条目 (catalog 工具按
  // TOOL_META 分域中文化, 门面 registry 行顶替对应 catalog 行)。搜索覆盖
  // 中文名 / 英文名 / desc / triggers。
  const q = query.trim().toLowerCase()
  const groups = useMemo<UnifiedGroup[]>(() => {
    const matchSkill = (s: SkillDef) =>
      !q || `${s.id} ${s.name} ${s.desc} ${s.triggers.join(' ')} ${(s.tools || []).join(' ')}`.toLowerCase().includes(q)
    const matchTool = (t: ToolCatalogEntry, zh: string) =>
      !q || `${t.name} ${zh} ${t.description}`.toLowerCase().includes(q)

    const sopMap = new Map<string, SkillDef[]>()
    const singleMap = new Map<string, Array<{ order: number; key: string; row: SingleRow }>>()
    const push = <T,>(m: Map<string, T[]>, k: string, v: T) => {
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(v)
    }

    for (const s of SKILL_REGISTRY) {
      if (FACADE_IDS.has(s.id)) continue  // 门面进单步区
      if (!matchSkill(s)) continue
      push(sopMap, REGISTRY_DOMAIN_MAP[s.domain || ''] || '其他', s)
    }
    // 单工具门面 (registry 表单入口; catalog 没拉到也照常显示)
    for (const s of SKILL_REGISTRY) {
      if (!FACADE_IDS.has(s.id)) continue
      if (!matchSkill(s)) continue
      const lock = tools?.find((t) => t.name === s.id)?.require_approval === true
      push(singleMap, REGISTRY_DOMAIN_MAP[s.domain || ''] || TOOL_META[s.id]?.domain || '其他', {
        order: META_ORDER.get(s.id) ?? Number.MAX_SAFE_INTEGER,
        key: s.id,
        row: { type: 'facade', skill: s, lock },
      })
    }
    for (const t of tools || []) {
      if (FACADE_IDS.has(t.name)) continue  // 门面顶替, catalog 条目隐藏 (去重)
      const zh = zhNameOf(t)
      if (!matchTool(t, zh)) continue
      push(singleMap, TOOL_META[t.name]?.domain || '其他', {
        order: META_ORDER.get(t.name) ?? Number.MAX_SAFE_INTEGER,
        key: t.name,
        row: { type: 'tool', tool: t, zh },
      })
    }

    return DOMAIN_ORDER
      .map((domain) => ({
        domain: domain as string,
        sops: sopMap.get(domain) || [],
        singles: (singleMap.get(domain) || [])
          .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
          .map((x) => x.row),
      }))
      .filter((g) => g.sops.length + g.singles.length > 0)
  }, [tools, q])

  // header 计数 (不受搜索影响): SOP = registry 非门面条目; 单步 = 门面 + 可见 catalog 工具
  const sopTotal = SKILL_REGISTRY.filter((s) => !FACADE_IDS.has(s.id)).length
  const singleTotal = FACADE_IDS.size + (tools?.filter((t) => !FACADE_IDS.has(t.name)).length ?? 0)

  if (!open) return null

  /** SOP 详情「由 N 个工具组合」chips: 面板内跳到对应单步条目 (门面→registry 行) */
  const jumpToTool = (name: string) => {
    const isFacade = FACADE_IDS.has(name)
    setSelection(isFacade ? { type: 'skill', id: name } : { type: 'tool', name })
    setCollapsed((p) => ({ ...p, [`d:${TOOL_META[name]?.domain || '其他'}`]: false }))
    requestAnimationFrame(() => {
      leftListRef.current
        ?.querySelector(`[data-row="${isFacade ? 'skill' : 'tool'}:${CSS.escape(name)}"]`)
        ?.scrollIntoView({ block: 'center' })
    })
  }

  const setToolValue = (key: string, v: string) => {
    setToolValues((prev) => ({ ...prev, [key]: v }))
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  /** 组 args: 空串的可选参数不传; number 转数字; json 解析 (失败就地报错返 null) */
  const buildArgs = (tool: ToolCatalogEntry): Record<string, unknown> | null => {
    const props = tool.input_schema?.properties || {}
    const args: Record<string, unknown> = {}
    const errors: Record<string, string> = {}
    for (const [key, schema] of Object.entries(props)) {
      const kind = fieldKind(key, schema)
      const raw = toolValues[key] ?? ''
      if (kind === 'boolean') {
        if (raw === 'true') args[key] = true
        else if (raw === 'false') args[key] = false
        continue
      }
      if (raw.trim() === '') continue  // 空 = 不传, 让后端用默认值
      if (kind === 'number') {
        const n = Number(raw)
        if (Number.isNaN(n)) { errors[key] = '不是合法数字'; continue }
        args[key] = n
      } else if (kind === 'json') {
        try { args[key] = JSON.parse(raw) } catch { errors[key] = 'JSON 解析失败，检查引号/逗号' }
      } else {
        args[key] = raw
      }
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return null
    }
    return args
  }

  const execute = async () => {
    if (!selectedTool || running) return
    const args = buildArgs(selectedTool)
    if (args === null) return
    const seq = ++runSeqRef.current
    setRunning(true)
    setResult(null)
    setCopied(false)
    try {
      const resp = await window.api.execTool({ tool_name: selectedTool.name, args })
      if (runSeqRef.current === seq) setResult(resp || { ok: false, error: 'empty_response' })
    } catch (e) {
      if (runSeqRef.current === seq) setResult({ ok: false, error: 'exec_failed', detail: (e as Error).message })
    } finally {
      if (runSeqRef.current === seq) setRunning(false)
    }
  }

  const md = extractMarkdown(result)
  const resultOk = result ? result.ok !== false : true
  const trace = result && typeof result === 'object' ? (result as Record<string, unknown>).trace : undefined
  // 主体展示去掉 trace (单独折叠), 其余原样
  const resultBody = (() => {
    if (!result) return null
    if (md !== null) return null
    const { trace: _t, ...rest } = result as Record<string, unknown>
    return JSON.stringify(rest, null, 2)
  })()

  const copyMd = async () => {
    if (md === null) return
    try {
      await navigator.clipboard.writeText(md)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* 剪贴板不可用忽略 */ }
  }

  const requiredKeys = new Set(selectedTool?.input_schema?.required || [])

  // registry 条目「发送到对话」可发性 (手改 prompt = 接管发送, 不再卡必填 — SKU 拉不到的逃生口)
  const generatedPrompt = selectedSkill ? selectedSkill.buildPrompt(skillValues) : ''
  const finalPrompt = (promptOverride ?? generatedPrompt).trim()
  const missingRequired = !selectedSkill || promptOverride != null ? [] : selectedSkill.inputs.filter(
    (i) => i.required && !(skillValues[i.key] || '').trim(),
  )
  const canSend = missingRequired.length === 0 && finalPrompt.length > 0

  const rowBase = (active: boolean) => cn(
    'w-full px-2 py-1.5 rounded-claude-sm text-left transition-colors',
    active
      ? 'bg-claude-accentBg dark:bg-claude-accentBgDark'
      : 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
  )

  const groupHeaderBtn = (key: string, label: React.ReactNode, count: number) => {
    const isCollapsed = collapsed[key] === true && !q  // 搜索时强制全展开
    return (
      <button
        type="button"
        onClick={() => setCollapsed((p) => ({ ...p, [key]: !(p[key] === true) }))}
        className={cn(
          'w-full flex items-center gap-1 px-1 pt-2.5 pb-1',
          'text-[10.5px] font-medium tracking-wide',
          'text-claude-textWeak dark:text-claude-textWeakDark',
          'hover:text-claude-text dark:hover:text-claude-textDark',
        )}
      >
        {isCollapsed
          ? <ChevronRight className="w-3 h-3 shrink-0" />
          : <ChevronDown className="w-3 h-3 shrink-0" />}
        <span>{label}</span>
        <span className="ml-auto">{count}</span>
      </button>
    )
  }

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full md:max-w-5xl h-[85vh] rounded-2xl',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-2xl flex flex-col overflow-hidden',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* === 顶部 header === */}
        <div className="px-5 py-3 border-b border-claude-border dark:border-claude-borderDark flex items-center gap-3 shrink-0">
          <Sparkles className="w-5 h-5 text-claude-accent dark:text-claude-accentDark" />
          <h2 className="text-base font-semibold text-claude-text dark:text-claude-textDark">
            技能与工具中心
          </h2>
          <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
            {sopTotal} 个多步 SOP + {tools ? singleTotal : '…'} 个单步，按业务域分组
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => { void refresh() }}
              disabled={loading}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-claude-sm text-[11px]',
                'text-claude-textSoft dark:text-claude-textSoftDark',
                'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark transition-colors',
                loading && 'opacity-50 cursor-wait',
              )}
            >
              <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
              刷新
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
              title="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* === 左栏: 全局搜索 + 业务域分组 + 全部工具组 === */}
          <div className="w-80 shrink-0 border-r border-claude-border dark:border-claude-borderDark flex flex-col min-h-0">
            <div className="p-2 shrink-0">
              <div className={cn(
                'flex items-center gap-2 px-2 py-1.5 rounded-claude-sm',
                'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
              )}>
                <Search className="w-3.5 h-3.5 text-claude-textWeak dark:text-claude-textWeakDark shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜技能/工具名/说明/话术…"
                  className={cn(
                    'flex-1 min-w-0 bg-transparent border-0 focus:outline-none text-xs',
                    'text-claude-text dark:text-claude-textDark',
                    'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
                  )}
                />
              </div>
            </div>
            <div ref={leftListRef} className="flex-1 overflow-y-auto px-2 pb-2">
              {loading && !tools && (
                <div className="flex items-center gap-2 px-2 py-2 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 拉取工具目录中…（SOP 条目可先用）
                </div>
              )}
              {loadError && (
                <div className="mx-1 my-2 px-2.5 py-2 rounded-claude-sm text-[11px] bg-claude-error/10 border border-claude-error/40 text-claude-error break-all">
                  目录拉取失败：{loadError}
                  <button type="button" onClick={() => { void refresh() }} className="ml-1 underline">重试</button>
                </div>
              )}
              {q && groups.length === 0 && (
                <div className="px-2 py-4 text-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                  没找到匹配条目
                </div>
              )}
              {/* --- 统一业务域分组: 多步 SOP 置顶 + 单步条目 --- */}
              {groups.map((g) => {
                const key = `d:${g.domain}`
                const isCollapsed = collapsed[key] === true && !q
                return (
                  <div key={g.domain}>
                    {groupHeaderBtn(key, g.domain, g.sops.length + g.singles.length)}
                    {!isCollapsed && (
                      <div className="flex flex-col gap-0.5">
                        {g.sops.map((s) => {
                          const active = selection?.type === 'skill' && selection.id === s.id
                          return (
                            <button
                              key={s.id}
                              type="button"
                              data-row={`skill:${s.id}`}
                              onClick={() => setSelection({ type: 'skill', id: s.id })}
                              className={rowBase(active)}
                            >
                              <span className="flex items-center gap-1.5">
                                <span className={cn(
                                  'text-xs font-medium truncate',
                                  active
                                    ? 'text-claude-accent dark:text-claude-accentDark'
                                    : 'text-claude-text dark:text-claude-textDark',
                                )}>
                                  {s.name}
                                </span>
                                <KindBadge kind="skill" />
                                {s.costWarning && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-claude-warning shrink-0" title={s.costWarning} />
                                )}
                              </span>
                              {/* 中文说明常显 (不靠 hover) */}
                              <span className="block mt-0.5 text-[11px] leading-snug text-claude-textSoft dark:text-claude-textSoftDark">
                                {s.desc}
                              </span>
                            </button>
                          )
                        })}
                        {g.singles.map((row) => {
                          if (row.type === 'facade') {
                            const s = row.skill
                            const active = selection?.type === 'skill' && selection.id === s.id
                            return (
                              <button
                                key={s.id}
                                type="button"
                                data-row={`skill:${s.id}`}
                                title={s.id}
                                onClick={() => setSelection({ type: 'skill', id: s.id })}
                                className={rowBase(active)}
                              >
                                <span className="flex items-center gap-1.5">
                                  <span className={cn(
                                    'text-xs font-medium truncate',
                                    active
                                      ? 'text-claude-accent dark:text-claude-accentDark'
                                      : 'text-claude-text dark:text-claude-textDark',
                                  )}>
                                    {s.name}
                                  </span>
                                  <KindBadge kind="tool" />
                                  {row.lock && (
                                    <span title="需老板审批（Human Gate）" className="shrink-0 inline-flex">
                                      <Lock className="w-3 h-3 text-claude-warning" />
                                    </span>
                                  )}
                                </span>
                                <span className="block mt-0.5 text-[11px] leading-snug line-clamp-2 text-claude-textSoft dark:text-claude-textSoftDark">
                                  {s.desc}
                                </span>
                              </button>
                            )
                          }
                          const t = row.tool
                          const active = selection?.type === 'tool' && selection.name === t.name
                          return (
                            <button
                              key={t.name}
                              type="button"
                              data-row={`tool:${t.name}`}
                              title={t.name}
                              onClick={() => setSelection({ type: 'tool', name: t.name })}
                              className={rowBase(active)}
                            >
                              <span className="flex items-center gap-1.5">
                                <span className={cn(
                                  'text-xs font-medium truncate',
                                  active
                                    ? 'text-claude-accent dark:text-claude-accentDark'
                                    : 'text-claude-text dark:text-claude-textDark',
                                )}>
                                  {row.zh}
                                </span>
                                <KindBadge kind="tool" />
                                {t.require_approval && (
                                  <span title="需老板审批（Human Gate）" className="shrink-0 inline-flex">
                                    <Lock className="w-3 h-3 text-claude-warning" />
                                  </span>
                                )}
                              </span>
                              {/* 中文说明常显: description 首段 clamp 2 行 (全文在右栏) */}
                              {t.description && (
                                <span className="block mt-0.5 text-[11px] leading-snug line-clamp-2 text-claude-textSoft dark:text-claude-textSoftDark">
                                  {t.description.split('\n')[0]}
                                </span>
                              )}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* === 右栏: registry 条目表单 / catalog 工具详情 === */}
          <div className="flex-1 min-w-0 overflow-y-auto">
            {selectedSkill ? (
              /* ---- registry 条目: 参数表单 → 发送到对话 ---- */
              <div className="p-5 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {selectedSkill.kind === 'skill'
                    ? <Sparkles className="w-4 h-4 shrink-0 text-claude-accent dark:text-claude-accentDark" />
                    : <Wrench className="w-4 h-4 shrink-0 text-claude-accent dark:text-claude-accentDark" />}
                  <span className="text-sm font-semibold text-claude-text dark:text-claude-textDark">
                    {selectedSkill.name}
                  </span>
                  <KindBadge kind={selectedSkill.kind} />
                  <span className={cn(
                    'px-1.5 py-0.5 rounded text-[10px] font-mono',
                    'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                    'text-claude-textWeak dark:text-claude-textWeakDark',
                  )}>
                    {selectedSkill.kind === 'skill' ? `/${selectedSkill.id}` : selectedSkill.id}
                  </span>
                </div>
                <p className="text-xs text-claude-textSoft dark:text-claude-textSoftDark">
                  {selectedSkill.desc}
                </p>

                {selectedSkill.costWarning && (
                  <div className={cn(
                    'flex items-start gap-2 px-2.5 py-1.5 rounded-claude-sm text-xs',
                    'bg-claude-warning/10 border border-claude-warning/40 text-claude-warning',
                  )}>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{selectedSkill.costWarning}</span>
                  </div>
                )}
                {selectedSkill.stepNote && (
                  <div className={cn(
                    'flex items-start gap-2 px-2.5 py-1.5 rounded-claude-sm text-xs',
                    'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                    'text-claude-textSoft dark:text-claude-textSoftDark',
                  )}>
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{selectedSkill.stepNote}</span>
                  </div>
                )}

                {/* 多步 SOP: 显著标明由哪几个工具组合 (→ 连接, 点 chip 跳对应单步条目) */}
                {selectedSkill.kind === 'skill' && selectedSkill.tools && selectedSkill.tools.length > 0 && (
                  <div className={cn(
                    'px-2.5 py-2 rounded-claude-sm',
                    'bg-purple-500/5 border border-purple-500/25',
                  )}>
                    <div className="text-xs font-semibold mb-1.5 text-purple-700 dark:text-purple-300">
                      由 {selectedSkill.tools.length} 个工具组合：
                    </div>
                    <div className="flex items-center gap-1 flex-wrap">
                      {selectedSkill.tools.map((tool, i) => (
                        <span key={tool} className="inline-flex items-center gap-1">
                          {i > 0 && (
                            <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">→</span>
                          )}
                          <button
                            type="button"
                            title={`${tool} — 点击跳到对应单步条目（可单独执行）`}
                            onClick={() => jumpToTool(tool)}
                            className={cn(
                              'px-1.5 py-0.5 rounded text-[10px] transition-colors',
                              'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                              'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                              'text-claude-textSoft dark:text-claude-textSoftDark',
                              'hover:text-claude-accent dark:hover:text-claude-accentDark',
                              'hover:border-claude-accent dark:hover:border-claude-accentDark',
                            )}
                          >
                            {TOOL_META[tool]?.zh || tool}
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {selectedSkill.inputs.length > 0 && (
                  <div className="space-y-2.5 pt-1">
                    {selectedSkill.inputs.map((inp) => (
                      <SkillInputField
                        key={`${selectedSkill.id}:${inp.key}`}
                        def={inp}
                        value={skillValues[inp.key] ?? ''}
                        dims={dims}
                        onChange={(v) => {
                          setSkillValues((prev) => ({ ...prev, [inp.key]: v }))
                          setPromptOverride(null)
                        }}
                      />
                    ))}
                  </div>
                )}

                {/* prompt 预览 (可编辑, 编辑后以 textarea 内容为准) */}
                <div>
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

                {missingRequired.length > 0 && (
                  <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
                    还差必填项：{missingRequired.map((i) => i.label).join('、')}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => { if (canSend) onSendToChat(finalPrompt) }}
                  disabled={!canSend}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-claude-sm text-xs font-medium transition-all',
                    canSend
                      ? 'bg-claude-accent dark:bg-claude-accentDark text-white shadow-md hover:opacity-90'
                      : 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textWeak cursor-not-allowed',
                  )}
                >
                  <Send className="w-3.5 h-3.5" />
                  发送到对话
                </button>
              </div>
            ) : !selectedTool ? (
              <div className="h-full flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark px-8 text-center">
                {selection?.type === 'tool' && !tools
                  ? (loadError ? 'KE 不可达 — 点「刷新」重试' : '拉取目录中…')
                  : '从左侧选一个条目 — 多步 SOP 填参数发进对话，单步工具填参数直接跑'}
              </div>
            ) : (
              /* ---- catalog 工具: 自动表单 + 直调 + 结果 + 点评 (原 ToolCatalogPanel) ---- */
              <div className="p-5 space-y-4">
                {/* 标题 (中文名一等, 英文名 mono 次显) + description */}
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-claude-text dark:text-claude-textDark">
                      {zhNameOf(selectedTool)}
                    </span>
                    <span className={cn(
                      'px-1.5 py-0.5 rounded text-[10px] font-mono',
                      'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                      'text-claude-textWeak dark:text-claude-textWeakDark',
                    )}>
                      {selectedTool.name}
                    </span>
                    <KindBadge kind="tool" />
                    {selectedTool.require_approval && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-claude-warning/10 border border-claude-warning/40 text-claude-warning"
                        title="需老板审批（Human Gate）"
                      >
                        <Lock className="w-2.5 h-2.5" /> Human Gate
                      </span>
                    )}
                  </div>
                  <pre className={cn(
                    'mt-2 whitespace-pre-wrap text-sm font-claude max-h-56 overflow-y-auto',
                    'px-3 py-2 rounded-claude-sm',
                    'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                    'text-claude-textSoft dark:text-claude-textSoftDark',
                  )}>
                    {selectedTool.description || '（无描述）'}
                  </pre>
                </div>

                {/* 自动表单 */}
                {Object.keys(selectedTool.input_schema?.properties || {}).length > 0 && (
                  <div className="space-y-2.5">
                    {Object.entries(selectedTool.input_schema.properties || {}).map(([key, schema]) => (
                      <SchemaField
                        key={`${selectedTool.name}:${key}`}
                        name={key}
                        schema={schema}
                        required={requiredKeys.has(key)}
                        value={toolValues[key] ?? ''}
                        error={fieldErrors[key]}
                        onChange={(v) => setToolValue(key, v)}
                      />
                    ))}
                  </div>
                )}

                {/* 执行 */}
                <button
                  type="button"
                  onClick={() => { void execute() }}
                  disabled={running}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-claude-sm text-xs font-medium transition-all',
                    running
                      ? 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textWeak cursor-wait'
                      : 'bg-claude-accent dark:bg-claude-accentDark text-white shadow-md hover:opacity-90',
                  )}
                >
                  {running
                    ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> 执行中…（长工具最多等 6-7 分钟）</>
                    : <><Play className="w-3.5 h-3.5" /> 执行</>}
                </button>

                {/* 结果区 */}
                {result && (
                  <div className="space-y-2">
                    {!resultOk && (
                      <div className="px-3 py-2 rounded-claude-sm text-xs bg-claude-error/10 border border-claude-error/40 text-claude-error">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          执行失败：{String((result as Record<string, unknown>).error || 'unknown')}
                        </div>
                        {Boolean((result as Record<string, unknown>).hint) && (
                          <div className="mt-1">hint: {String((result as Record<string, unknown>).hint)}</div>
                        )}
                        {Boolean((result as Record<string, unknown>).detail) && (
                          <div className="mt-1 break-all opacity-80">{String((result as Record<string, unknown>).detail)}</div>
                        )}
                      </div>
                    )}

                    {md !== null ? (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => { void copyMd() }}
                          className={cn(
                            'absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-claude-sm text-[10.5px]',
                            'bg-claude-card dark:bg-claude-cardDark',
                            'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                            'text-claude-textSoft dark:text-claude-textSoftDark',
                            'hover:text-claude-text dark:hover:text-claude-textDark',
                          )}
                        >
                          {copied ? <><Check className="w-3 h-3 text-claude-success" /> 已复制</> : <><Copy className="w-3 h-3" /> 复制</>}
                        </button>
                        <pre className={cn(
                          'whitespace-pre-wrap text-xs px-3 py-2.5 rounded-claude-sm max-h-[40vh] overflow-y-auto',
                          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                          'text-claude-text dark:text-claude-textDark',
                        )}>
                          {md}
                        </pre>
                      </div>
                    ) : resultBody !== null && (
                      <pre className={cn(
                        'whitespace-pre-wrap text-[11px] font-mono px-3 py-2.5 rounded-claude-sm max-h-[40vh] overflow-y-auto break-all',
                        'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                        'text-claude-text dark:text-claude-textDark',
                      )}>
                        {resultBody}
                      </pre>
                    )}

                    {trace !== undefined && trace !== null && (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark">
                          trace（final_prompt / params / cost_estimate）
                        </summary>
                        <pre className={cn(
                          'mt-1 whitespace-pre-wrap text-[11px] font-mono px-3 py-2.5 rounded-claude-sm max-h-72 overflow-y-auto break-all',
                          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                          'text-claude-textSoft dark:text-claude-textSoftDark',
                        )}>
                          {JSON.stringify(trace, null, 2)}
                        </pre>
                      </details>
                    )}

                    {/* 工具级点评 (反馈飞轮铁律 D: 复用 rate-tool-call 通路, 常显) */}
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[10.5px] text-claude-textWeak dark:text-claude-textWeakDark">
                        这次调用怎么样？
                      </span>
                      <ToolFeedback toolName={selectedTool.name} visible={true} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** input_schema 单字段自动控件: string/textarea/number/boolean/json */
function SchemaField({ name, schema, required, value, error, onChange }: {
  name: string
  schema: any
  required: boolean
  value: string
  error?: string
  onChange: (v: string) => void
}) {
  const kind = fieldKind(name, schema)
  const desc = String(schema?.description || '')
  const inputCls = cn(
    'w-full px-2.5 py-1.5 text-xs rounded-claude-sm',
    'bg-claude-bg dark:bg-claude-bgDark',
    'border text-claude-text dark:text-claude-textDark',
    error
      ? 'border-claude-error'
      : 'border-claude-borderSoft dark:border-claude-borderSoftDark',
    'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
    'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
  )

  if (kind === 'boolean') {
    return (
      <label className="flex items-start gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={value === 'true'}
          onChange={(e) => onChange(e.target.checked ? 'true' : 'false')}
          className="mt-0.5 accent-claude-accent dark:accent-claude-accentDark"
        />
        <span className="min-w-0">
          <span className="text-xs font-mono text-claude-text dark:text-claude-textDark">
            {name}{required && <span className="text-claude-error"> *</span>}
          </span>
          {desc && (
            <span className="block text-[10.5px] text-claude-textWeak dark:text-claude-textWeakDark">{desc}</span>
          )}
        </span>
      </label>
    )
  }

  return (
    <div>
      <label className="block mb-1">
        <span className="text-xs font-mono text-claude-text dark:text-claude-textDark">
          {name}{required && <span className="text-claude-error"> *</span>}
        </span>
        {desc && (
          <span className="block text-[10.5px] text-claude-textWeak dark:text-claude-textWeakDark">{desc}</span>
        )}
      </label>
      {kind === 'textarea' || kind === 'json' ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={kind === 'json' ? 3 : 4}
          placeholder={kind === 'json' ? 'JSON 格式，如 ["a","b"] 或 {"k":"v"}' : undefined}
          className={cn(inputCls, 'resize-y', kind === 'json' && 'font-mono')}
        />
      ) : (
        <input
          type={kind === 'number' ? 'number' : 'text'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls}
        />
      )}
      {error && <div className="mt-0.5 text-[10.5px] text-claude-error">{error}</div>}
    </div>
  )
}
/* eslint-enable @typescript-eslint/no-explicit-any */
