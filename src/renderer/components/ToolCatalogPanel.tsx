import { useEffect, useMemo, useRef, useState } from 'react'
import {
  X, RefreshCw, Search, Lock, Loader2, Copy, Check, Play, Wrench,
  ChevronDown, ChevronRight, AlertTriangle,
} from 'lucide-react'
import type { ToolCatalogEntry } from '@shared/types'
import { cn } from '@/lib/cn'
import { ToolFeedback } from './ToolFeedback'

/**
 * 工具全集面板 (2026-06-12)
 *
 * 全屏 modal (布局照 BugLibraryModal): 左栏搜索 + 前缀启发式分组的 78 个 MCP tool
 * 列表, 右栏选中工具详情 — description 全文 + input_schema 自动表单 + 执行 +
 * 结果区 (markdown 优先 / JSON 兜底 / trace 折叠) + ToolFeedback 点评 (复用
 * rate-tool-call 通路, visible 常显).
 *
 * 数据流: window.api.getToolCatalog() → KE GET /api/v1/mcp/catalog/tools (打开时
 * 拉一次, 「刷新」重拉); 执行 window.api.execTool() → POST catalog/exec (main 侧
 * 420s 超时, LLM 长工具最长 ~6 分钟). 非 2xx body 透传, 前端红底显 error+hint.
 *
 * 入口: Sidebar「🧰 工具全集」按钮 + skill 卡片 tools chip (CustomEvent
 * 'open-tool-catalog' → ChatLayout 监听 → initialTool 定位).
 */

interface Props {
  open: boolean
  onClose: () => void
  /** skill 卡片 chip 跳转: 打开即定位到该工具 */
  initialTool?: string | null
}

/** 分组前缀启发式 (顺序敏感: 知识库/诊断的特例先判, 再判通用前缀) */
function groupOf(name: string): string {
  if (name.startsWith('kb_') || name === 'search_kb' || name.startsWith('summarize') || name.startsWith('parse_')) return '知识库'
  if (name.startsWith('diagnose') || name.startsWith('explain_') || name.startsWith('resolve_')) return '诊断'
  if (name.startsWith('generate_')) return '生成'
  if (name.startsWith('pipeline_')) return '链路血缘'
  if (name.startsWith('fetch_') || name.startsWith('platform_') || name.startsWith('ingest_')) return '取数'
  if (name.startsWith('query_') || name.startsWith('list_') || name.startsWith('get_')) return '查询'
  return '其他'
}

const GROUP_ORDER = ['生成', '链路血缘', '查询', '取数', '诊断', '知识库', '其他']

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

/** 表单初值: default 预填 (boolean 转 'true'/'false', json 类 stringify) */
function initFormValues(tool: ToolCatalogEntry): Record<string, string> {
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

export function ToolCatalogPanel({ open, onClose, initialTool }: Props) {
  const [tools, setTools] = useState<ToolCatalogEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [selectedName, setSelectedName] = useState<string | null>(null)

  // 表单 + 执行态 (选中工具变更时重置)
  const [values, setValues] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<Record<string, unknown> | null>(null)
  const [copied, setCopied] = useState(false)
  // 关闭/切工具后晚到的执行结果丢弃 (420s 长工具期间老板可能换了选中)
  const runSeqRef = useRef(0)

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

  // skill 卡片 chip 跳转定位
  useEffect(() => {
    if (open && initialTool) setSelectedName(initialTool)
  }, [open, initialTool])

  const selected = useMemo(
    () => tools?.find((t) => t.name === selectedName) || null,
    [tools, selectedName],
  )

  // 选中工具变化 → 重置表单/结果
  useEffect(() => {
    setValues(selected ? initFormValues(selected) : {})
    setFieldErrors({})
    setResult(null)
    setCopied(false)
  }, [selected])

  const grouped = useMemo(() => {
    if (!tools) return []
    const q = query.trim().toLowerCase()
    const filtered = q
      ? tools.filter((t) => `${t.name} ${t.description}`.toLowerCase().includes(q))
      : tools
    const byGroup = new Map<string, ToolCatalogEntry[]>()
    for (const t of filtered) {
      const g = groupOf(t.name)
      if (!byGroup.has(g)) byGroup.set(g, [])
      byGroup.get(g)!.push(t)
    }
    return GROUP_ORDER.filter((g) => byGroup.has(g)).map((g) => ({
      group: g,
      items: byGroup.get(g)!.sort((a, b) => a.name.localeCompare(b.name)),
    }))
  }, [tools, query])

  if (!open) return null

  const setValue = (key: string, v: string) => {
    setValues((prev) => ({ ...prev, [key]: v }))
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
      const raw = values[key] ?? ''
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
    if (!selected || running) return
    const args = buildArgs(selected)
    if (args === null) return
    const seq = ++runSeqRef.current
    setRunning(true)
    setResult(null)
    setCopied(false)
    try {
      const resp = await window.api.execTool({ tool_name: selected.name, args })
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

  const requiredKeys = new Set(selected?.input_schema?.required || [])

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
          <Wrench className="w-5 h-5 text-claude-accent dark:text-claude-accentDark" />
          <h2 className="text-base font-semibold text-claude-text dark:text-claude-textDark">
            工具全集
          </h2>
          <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
            {tools ? `${tools.length} 个 MCP tool · 填参数直接跑` : 'omni MCP tool 目录'}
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
          {/* === 左栏: 搜索 + 分组列表 === */}
          <div className="w-64 shrink-0 border-r border-claude-border dark:border-claude-borderDark flex flex-col min-h-0">
            <div className="p-2 shrink-0">
              <div className={cn(
                'flex items-center gap-2 px-2 py-1.5 rounded-claude-sm',
                'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
              )}>
                <Search className="w-3.5 h-3.5 text-claude-textWeak dark:text-claude-textWeakDark shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜工具名/描述…"
                  className={cn(
                    'flex-1 min-w-0 bg-transparent border-0 focus:outline-none text-xs',
                    'text-claude-text dark:text-claude-textDark',
                    'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
                  )}
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-2">
              {loading && !tools && (
                <div className="flex items-center gap-2 px-2 py-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> 拉取目录中…
                </div>
              )}
              {loadError && (
                <div className="mx-1 my-2 px-2.5 py-2 rounded-claude-sm text-[11px] bg-claude-error/10 border border-claude-error/40 text-claude-error break-all">
                  目录拉取失败：{loadError}
                  <button type="button" onClick={() => { void refresh() }} className="ml-1 underline">重试</button>
                </div>
              )}
              {tools && grouped.length === 0 && (
                <div className="px-2 py-4 text-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                  没找到匹配工具
                </div>
              )}
              {grouped.map(({ group, items }) => {
                const isCollapsed = collapsed[group] === true
                return (
                  <div key={group}>
                    <button
                      type="button"
                      onClick={() => setCollapsed((p) => ({ ...p, [group]: !isCollapsed }))}
                      className={cn(
                        'w-full flex items-center gap-1 px-1 pt-2 pb-1',
                        'text-[10px] font-medium tracking-wide',
                        'text-claude-textWeak dark:text-claude-textWeakDark',
                        'hover:text-claude-text dark:hover:text-claude-textDark',
                      )}
                    >
                      {isCollapsed
                        ? <ChevronRight className="w-3 h-3 shrink-0" />
                        : <ChevronDown className="w-3 h-3 shrink-0" />}
                      <span>{group}</span>
                      <span className="ml-auto">{items.length}</span>
                    </button>
                    {!isCollapsed && (
                      <div className="flex flex-col gap-0.5">
                        {items.map((t) => (
                          <button
                            key={t.name}
                            type="button"
                            onClick={() => setSelectedName(t.name)}
                            className={cn(
                              'w-full flex items-center gap-1.5 px-2 py-1 rounded-claude-sm text-left transition-colors',
                              selectedName === t.name
                                ? 'bg-claude-accentBg dark:bg-claude-accentBgDark text-claude-accent dark:text-claude-accentDark'
                                : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                            )}
                          >
                            <span className="text-[11px] font-mono truncate flex-1">{t.name}</span>
                            {t.require_approval && (
                              <span title="需老板审批（Human Gate）" className="shrink-0 inline-flex">
                                <Lock className="w-3 h-3 text-claude-warning" />
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* === 右栏: 工具详情 + 表单 + 结果 === */}
          <div className="flex-1 min-w-0 overflow-y-auto">
            {!selected ? (
              <div className="h-full flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                {tools ? '从左侧选一个工具' : loadError ? 'KE 不可达 — 点「刷新」重试' : ' '}
              </div>
            ) : (
              <div className="p-5 space-y-4">
                {/* 标题 + description */}
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold font-mono text-claude-text dark:text-claude-textDark">
                      {selected.name}
                    </span>
                    {selected.require_approval && (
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
                    {selected.description || '（无描述）'}
                  </pre>
                </div>

                {/* 自动表单 */}
                {Object.keys(selected.input_schema?.properties || {}).length > 0 && (
                  <div className="space-y-2.5">
                    {Object.entries(selected.input_schema.properties || {}).map(([key, schema]) => (
                      <SchemaField
                        key={`${selected.name}:${key}`}
                        name={key}
                        schema={schema}
                        required={requiredKeys.has(key)}
                        value={values[key] ?? ''}
                        error={fieldErrors[key]}
                        onChange={(v) => setValue(key, v)}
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
                      <ToolFeedback toolName={selected.name} visible={true} />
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
