import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react'
import type { ChatMessage, ExecutionStep } from '@shared/types'
import { cn } from '@/lib/cn'
import { BugReportButton } from './BugReportButton'
import { ToolFeedback } from './ToolFeedback'

/**
 * 切片 5: ToolCallChip 重设 + 多层 trace 渲染
 *
 * 设计:
 * - 折叠态: 灰色 chip (Wrench + tool_name + latency + status icon), 整个可点击
 * - 展开态: 顶部 chip + 下方 input/output 折叠块 + (如有) trace 多层块
 * - trace 字段从 tool_result.raw_result 里 try-parse 提取
 *   (raw_result 可能是 string JSON 或 [{ text: '...' }] 形式)
 *
 * 用法:
 *   <ToolCallChip
 *     toolName={m.tool_name}
 *     args={m.tool_args}
 *     status={m.tool_status}
 *     toolUseId={m.tool_use_id}
 *     messages={messages}   // 用来匹配同 tool_use_id 的 tool_result
 *   />
 */
interface Props {
  toolName: string
  args: Record<string, unknown> | undefined
  status: 'pending' | 'completed' | 'error'
  toolUseId: string | undefined
  /** 完整消息数组, 用于找匹配 tool_use_id 的 tool_result */
  messages?: ChatMessage[]
  /** 显式传 result, 覆盖 messages 自动匹配 */
  result?: {
    rawResult: unknown
  }
  /** 显式传 latency (ms), 覆盖根据 timestamp 自动算 */
  latencyMs?: number
  /** Bug 报告: 这条 tool call 所属的 session_id (用于 🐛 按钮记账, 可空) */
  sessionId?: string
  /** 执行过程时间线: 最新一组默认展开 (老板"默认展开省手点"), 历史折叠 */
  defaultOpen?: boolean
}

interface TraceInfo {
  provider?: string
  model_provider?: string
  model?: string
  final_prompt?: string
  params?: Record<string, unknown>
  cost_estimate?: string | number
  cost_usd?: number
  latency_ms?: number
  retrieved_sources?: unknown[]
  [key: string]: unknown
}

/** 从 raw_result 里 try-parse 出 trace 字段 + parsed output */
function parseRawResult(rawResult: unknown): {
  parsed: unknown
  trace: TraceInfo | null
} {
  let obj: unknown = rawResult
  if (typeof rawResult === 'string') {
    try {
      obj = JSON.parse(rawResult)
    } catch {
      return { parsed: rawResult, trace: null }
    }
  } else if (
    Array.isArray(rawResult) &&
    rawResult.length > 0 &&
    typeof (rawResult[0] as { text?: unknown })?.text === 'string'
  ) {
    try {
      obj = JSON.parse((rawResult[0] as { text: string }).text)
    } catch {
      return { parsed: rawResult, trace: null }
    }
  }
  let trace: TraceInfo | null = null
  if (obj && typeof obj === 'object' && 'trace' in obj) {
    const t = (obj as { trace: unknown }).trace
    if (t && typeof t === 'object') {
      trace = t as TraceInfo
    }
  }
  return { parsed: obj, trace }
}

export function ToolCallChip({
  toolName,
  args,
  status,
  toolUseId,
  messages,
  result,
  latencyMs,
  sessionId,
  defaultOpen = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen)
  // defaultOpen 随"是否最新一组"变化 (时间线新增组时旧组翻 false) → 同步展开态,
  // 否则 useState 只在 mount 取一次, 旧组 chip 会永远停在展开 (审查确认的 stale-prop bug)。
  useEffect(() => { setOpen(defaultOpen) }, [defaultOpen])
  // Bug 报告 hover 状态 (跟 MessageBubble 同模式)
  const [hover, setHover] = useState(false)

  // 找匹配的 tool_result
  const matchedResult = useMemo(() => {
    if (result) return result
    if (!toolUseId || !messages) return undefined
    const m = messages.find(
      (msg) => msg.role === 'tool_result' && msg.tool_use_id === toolUseId,
    )
    if (!m) return undefined
    return { rawResult: m.raw_result }
  }, [result, toolUseId, messages])

  // try-parse 提取 trace + parsed output
  const { parsed, trace } = useMemo(() => {
    if (!matchedResult) return { parsed: undefined, trace: null }
    return parseRawResult(matchedResult.rawResult)
  }, [matchedResult])

  // 执行过程展开: 工具内部步骤 (Phase B, 随 result.steps 流转) + 可读结果小结 (折叠态也显示)
  const innerSteps = useMemo(() => extractSteps(parsed), [parsed])
  const resultSummary = useMemo(() => summarizeResult(toolName, parsed), [toolName, parsed])

  // 自动算 latency_ms: trace.latency_ms 优先, 其次 prop
  const effectiveLatencyMs = useMemo(() => {
    if (typeof latencyMs === 'number') return latencyMs
    if (trace?.latency_ms && typeof trace.latency_ms === 'number')
      return trace.latency_ms
    return null
  }, [latencyMs, trace])

  return (
    <div
      className="inline-flex flex-col items-start gap-1.5 max-w-2xl min-w-[14rem]"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {/* === 折叠态 chip === */}
      <div className="inline-flex items-center gap-1.5 max-w-full">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={cn(
            'inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs transition-colors',
            'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
            'border border-claude-borderSoft dark:border-claude-borderSoftDark',
            'hover:border-claude-accent dark:hover:border-claude-accentDark',
            'text-claude-textSoft dark:text-claude-textSoftDark',
          )}
        >
          {open ? (
            <ChevronDown className="w-3 h-3 text-claude-textSoft dark:text-claude-textSoftDark" />
          ) : (
            <ChevronRight className="w-3 h-3 text-claude-textSoft dark:text-claude-textSoftDark" />
          )}
          <Wrench className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
          <span className="font-mono font-medium text-claude-text dark:text-claude-textDark">
            {toolName}
          </span>
          {effectiveLatencyMs !== null && (
            <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark font-mono">
              {formatLatency(effectiveLatencyMs)}
            </span>
          )}
          <span className="text-claude-textWeak dark:text-claude-textWeakDark">·</span>
          {status === 'pending' && (
            <Loader2 className="w-3 h-3 animate-spinner-rotate text-claude-accent dark:text-claude-accentDark" />
          )}
          {status === 'completed' && (
            <Check className="w-3 h-3 text-claude-success" strokeWidth={3} />
          )}
          {status === 'error' && <XCircle className="w-3 h-3 text-claude-error" />}
          {trace && (
            <span
              className={cn(
                'ml-1 text-[9px] px-1.5 py-0.5 rounded-full font-semibold',
                'bg-claude-accentBg dark:bg-claude-accentBgDark',
                'text-claude-accent dark:text-claude-accentDark',
              )}
            >
              LLM
            </span>
          )}
        </button>
        {/* 工具级反馈 👍👎: 跑完才出（pending 时评没意义）→ KE 按 tool_name 评最近一条 */}
        {status !== 'pending' && (
          <ToolFeedback toolName={toolName} visible={hover} />
        )}
        {/* Bug 报告: hover tool chip 时浮出, 单独路径 (tool 失败往往是另一种 bug 模式) */}
        {sessionId && (
          <BugReportButton
            sessionId={sessionId}
            toolUseId={toolUseId}
            visible={hover}
            contextLabel={`ToolCallChip · ${toolName}`}
          />
        )}
      </div>

      {/* 折叠态可读小结: 一眼看出"这步干出了啥" (点一下展开看全貌) */}
      {!open && resultSummary && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(
            'text-left text-[11px] pl-6 -mt-0.5 max-w-full truncate',
            'text-claude-textSoft dark:text-claude-textSoftDark',
            'hover:text-claude-text dark:hover:text-claude-textDark transition-colors',
          )}
          title={resultSummary}
        >
          <span className="opacity-50">↳ </span>
          {resultSummary}
        </button>
      )}

      {/* === 展开态 === */}
      {open && (
        <div
          className={cn(
            'w-full rounded-claude-md overflow-hidden',
            'bg-claude-card dark:bg-claude-cardDark',
            'border border-claude-border dark:border-claude-borderDark',
            'flex flex-col',
          )}
        >
          {/* 内部步骤 (Phase B): 重工具吐出的执行步骤, 默认展开让老板看见怎么一步步推出来的 */}
          {innerSteps && innerSteps.length > 0 && <StepsBlock steps={innerSteps} />}

          {/* input */}
          <Section title="input" data={args && Object.keys(args).length > 0 ? args : undefined} />

          {/* output (parsed JSON if possible, else raw) */}
          {matchedResult ? (
            <Section title="output" data={parsed ?? matchedResult.rawResult} />
          ) : status === 'pending' ? (
            <SectionEmpty title="output" placeholder="(等待返回...)" />
          ) : (
            <SectionEmpty title="output" placeholder="(无返回数据)" />
          )}

          {/* trace (次级 LLM) */}
          {trace && <TraceBlock trace={trace} />}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Section: input / output 通用块
// ─────────────────────────────────────────────────────────────
function Section({ title, data }: { title: string; data: unknown }) {
  const [open, setOpen] = useState(false)
  const text = useMemo(
    () => (data === undefined || data === null ? '' : safeStringify(data)),
    [data],
  )
  if (data === undefined || data === null) {
    return <SectionEmpty title={title} placeholder="(empty)" />
  }
  return (
    <div className="border-b last:border-b-0 border-claude-borderSoft dark:border-claude-borderSoftDark">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'w-full flex items-center gap-2 px-3 py-1.5 text-left',
          'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
          'transition-colors',
        )}
      >
        {open ? (
          <ChevronDown className="w-3 h-3 text-claude-textSoft dark:text-claude-textSoftDark" />
        ) : (
          <ChevronRight className="w-3 h-3 text-claude-textSoft dark:text-claude-textSoftDark" />
        )}
        <span className="text-[11px] font-semibold text-claude-text dark:text-claude-textDark">
          {title}
        </span>
        <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark font-mono">
          · {text.length.toLocaleString()} chars
        </span>
        <div className="ml-auto">
          <CopyButton text={text} />
        </div>
      </button>
      {open && (
        <pre
          className={cn(
            'px-3 py-2 text-[11px] font-mono',
            'text-claude-text dark:text-claude-textDark',
            'bg-claude-bgSoft/60 dark:bg-claude-bgSoftDark/60',
            'overflow-x-auto max-h-80 whitespace-pre',
          )}
        >
          {text}
        </pre>
      )}
    </div>
  )
}

function SectionEmpty({ title, placeholder }: { title: string; placeholder: string }) {
  return (
    <div className="border-b last:border-b-0 border-claude-borderSoft dark:border-claude-borderSoftDark px-3 py-1.5 flex items-center gap-2">
      <span className="text-[11px] font-semibold text-claude-text dark:text-claude-textDark">
        {title}
      </span>
      <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark italic">
        {placeholder}
      </span>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// TraceBlock: 次级 LLM trace 多层渲染
// ─────────────────────────────────────────────────────────────
function TraceBlock({ trace }: { trace: TraceInfo }) {
  const [open, setOpen] = useState(true)
  const provider =
    (typeof trace.provider === 'string' && trace.provider) ||
    (typeof trace.model_provider === 'string' && trace.model_provider) ||
    '?'
  const model = (typeof trace.model === 'string' && trace.model) || '?'
  const finalPrompt =
    typeof trace.final_prompt === 'string' ? trace.final_prompt : ''
  const params =
    trace.params && typeof trace.params === 'object'
      ? (trace.params as Record<string, unknown>)
      : null
  const cost =
    typeof trace.cost_usd === 'number'
      ? `$${trace.cost_usd.toFixed(4)}`
      : typeof trace.cost_estimate === 'number'
        ? `$${trace.cost_estimate.toFixed(4)}`
        : typeof trace.cost_estimate === 'string'
          ? trace.cost_estimate
          : ''
  const sources =
    Array.isArray(trace.retrieved_sources) ? trace.retrieved_sources : null

  return (
    <div
      className={cn(
        'border-t border-claude-borderSoft dark:border-claude-borderSoftDark',
        'bg-claude-accentBg/40 dark:bg-claude-accentBgDark/40',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'w-full flex items-center gap-2 px-3 py-1.5 text-left',
          'hover:bg-claude-accentBg dark:hover:bg-claude-accentBgDark',
          'transition-colors',
        )}
      >
        {open ? (
          <ChevronDown className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
        ) : (
          <ChevronRight className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
        )}
        <Zap className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
        <span className="text-[11px] font-semibold text-claude-accent dark:text-claude-accentDark">
          trace · 次级 LLM
        </span>
        <span className="ml-auto text-[10px] text-claude-textSoft dark:text-claude-textSoftDark font-mono">
          {provider} · {model}
        </span>
      </button>

      {open && (
        <div className="px-3 pb-2 pt-1 space-y-1.5 text-[11px] text-claude-textSoft dark:text-claude-textSoftDark">
          {/* final_prompt (子折叠) */}
          {finalPrompt && (
            <SubFold title={`final_prompt · ${finalPrompt.length.toLocaleString()} chars`} text={finalPrompt} preWrap />
          )}

          {/* params (子折叠) */}
          {params && Object.keys(params).length > 0 && (
            <SubFold
              title="params"
              text={safeStringify(params)}
            />
          )}

          {/* retrieved_sources (子折叠 + 展开看 raw) */}
          {sources && sources.length > 0 && (
            <SubFold
              title={`retrieved_sources · ${sources.length} 条`}
              text={safeStringify(sources)}
            />
          )}

          {/* latency + cost 行内 */}
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 pt-0.5">
            {typeof trace.latency_ms === 'number' && (
              <span>
                latency:{' '}
                <span className="font-mono text-claude-text dark:text-claude-textDark">
                  {formatLatency(trace.latency_ms)}
                </span>
              </span>
            )}
            {cost && (
              <span>
                cost:{' '}
                <span className="font-mono text-claude-text dark:text-claude-textDark">
                  {cost}
                </span>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** trace 内嵌折叠块 (final_prompt / params / retrieved_sources) */
function SubFold({
  title,
  text,
  preWrap,
}: {
  title: string
  text: string
  preWrap?: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-1 text-left hover:text-claude-text dark:hover:text-claude-textDark"
      >
        {open ? (
          <ChevronDown className="w-2.5 h-2.5" />
        ) : (
          <ChevronRight className="w-2.5 h-2.5" />
        )}
        <span>{title}</span>
        <div className="ml-auto">
          <CopyButton text={text} small />
        </div>
      </button>
      {open && (
        <pre
          className={cn(
            'mt-1 px-2 py-1.5 rounded-claude-sm',
            'bg-claude-card dark:bg-claude-cardDark',
            'border border-claude-borderSoft dark:border-claude-borderSoftDark',
            'text-[10.5px] font-mono text-claude-text dark:text-claude-textDark',
            'overflow-x-auto overflow-y-auto max-h-64',
            preWrap ? 'whitespace-pre-wrap' : 'whitespace-pre',
          )}
        >
          {text}
        </pre>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// CopyButton: 复制 + "已复制" toast (1.5s 自动隐藏)
// ─────────────────────────────────────────────────────────────
function CopyButton({ text, small }: { text: string; small?: boolean }) {
  const [copied, setCopied] = useState(false)
  const onClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard
        .writeText(text)
        .then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
        .catch(() => undefined)
    }
  }
  return (
    <span className="inline-flex items-center gap-1">
      {copied && (
        <span
          className={cn(
            'text-claude-success font-medium',
            small ? 'text-[9px]' : 'text-[10px]',
          )}
        >
          已复制
        </span>
      )}
      <button
        type="button"
        onClick={onClick}
        title="复制"
        className={cn(
          'inline-flex items-center justify-center rounded',
          'text-claude-textWeak dark:text-claude-textWeakDark',
          'hover:text-claude-accent dark:hover:text-claude-accentDark',
          'transition-colors',
        )}
      >
        <Copy className={small ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
      </button>
    </span>
  )
}

// ─────────────────────────────────────────────────────────────
// StepsBlock: 工具内部执行步骤 (Phase B) — 默认展开, 一行一步
// ─────────────────────────────────────────────────────────────
function StepsBlock({ steps }: { steps: ExecutionStep[] }) {
  const [open, setOpen] = useState(true)
  return (
    <div
      className={cn(
        'border-b last:border-b-0 border-claude-borderSoft dark:border-claude-borderSoftDark',
        'bg-claude-accentBg/20 dark:bg-claude-accentBgDark/20',
      )}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={cn(
          'w-full flex items-center gap-2 px-3 py-1.5 text-left',
          'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark transition-colors',
        )}
      >
        {open ? (
          <ChevronDown className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
        ) : (
          <ChevronRight className="w-3 h-3 text-claude-accent dark:text-claude-accentDark" />
        )}
        <span className="text-[11px] font-semibold text-claude-text dark:text-claude-textDark">
          内部步骤
        </span>
        <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark font-mono">
          · {steps.length} 步
        </span>
      </button>
      {open && (
        <ol className="px-3 pb-2 pt-0.5 space-y-1">
          {steps.map((s, idx) => (
            <li key={s.i ?? idx} className="flex items-start gap-2 text-[11px] leading-snug">
              <span className="shrink-0 w-3 text-center" aria-hidden>{stepStatusDot(s.status)}</span>
              <span className="font-mono text-claude-textWeak dark:text-claude-textWeakDark shrink-0">
                {s.i ?? idx + 1}.
              </span>
              <span className="text-claude-text dark:text-claude-textDark font-medium shrink-0">
                {s.label}
              </span>
              {s.detail && (
                <span className="text-claude-textSoft dark:text-claude-textSoftDark min-w-0 break-words">
                  — {s.detail}
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** 步骤状态点: ok ✓绿 / skip ◦灰 / warn !琥珀 / error ✗红 */
function stepStatusDot(status?: 'ok' | 'skip' | 'warn' | 'error') {
  if (status === 'error') return <span className="text-claude-error">✗</span>
  if (status === 'warn') return <span className="text-amber-500">!</span>
  if (status === 'skip') return <span className="text-claude-textWeak dark:text-claude-textWeakDark">◦</span>
  return <span className="text-claude-success">✓</span>
}

const VALID_STEP_STATUS = new Set(['ok', 'skip', 'warn', 'error'])

/** 从 parsed result 抽工具内部 steps (Phase B 契约: steps[]{i,label,detail?,status?}) */
function extractSteps(parsed: unknown): ExecutionStep[] | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const s = (parsed as { steps?: unknown }).steps
  if (!Array.isArray(s) || s.length === 0) return null
  const out = s
    .filter(
      (x): x is ExecutionStep =>
        !!x && typeof x === 'object' && typeof (x as { label?: unknown }).label === 'string',
    )
    .map((x, idx) => ({
      i: typeof x.i === 'number' ? x.i : idx + 1,
      label: x.label,
      detail: typeof x.detail === 'string' ? x.detail : undefined,
      // 越界 status 不当 ok 蒙混 (审查: 非枚举值会被 stepStatusDot 当绿✓) → 置空走中性
      status: VALID_STEP_STATUS.has(x.status as string) ? x.status : undefined,
    }))
  return out.length > 0 ? out : null
}

/** 折叠态可读小结: 已知重工具拼"价值/需求/定位", 通用回退取短字段 (没有就 null 不显示) */
function summarizeResult(_toolName: string, parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object') return null
  const o = parsed as Record<string, unknown>
  if (o.ok === false) {
    const err =
      (typeof o.error === 'string' && o.error) ||
      (typeof o.hint === 'string' && o.hint) ||
      '失败'
    return `✗ ${err}`
  }
  const parts: string[] = []
  const pos =
    o.position && typeof o.position === 'object'
      ? (o.position as Record<string, unknown>).label
      : undefined
  if (typeof o.value_verdict === 'string') parts.push(`价值 ${o.value_verdict}`)
  if (typeof o.demand_verdict === 'string') parts.push(`需求 ${o.demand_verdict}`)
  if (typeof pos === 'string') parts.push(`定位 ${pos}`)
  if (parts.length > 0) return parts.join(' · ')
  for (const k of ['summary', 'answer', 'one_liner']) {
    const v = o[k]
    if (typeof v === 'string' && v.trim()) {
      const nl = v.indexOf('\n')
      return (nl >= 0 ? v.slice(0, nl) : v).trim().slice(0, 110)
    }
  }
  return null
}

// ─────────────────────────────────────────────────────────────
// utils
// ─────────────────────────────────────────────────────────────
function formatLatency(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(0)}ms`
  if (ms < 10000) return `${(ms / 1000).toFixed(2)}s`
  return `${(ms / 1000).toFixed(1)}s`
}

function safeStringify(data: unknown): string {
  if (typeof data === 'string') return data
  try {
    return JSON.stringify(data, null, 2)
  } catch {
    return String(data)
  }
}
