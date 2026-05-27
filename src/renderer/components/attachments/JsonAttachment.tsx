import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Copy, Check, Braces } from 'lucide-react'
import { cn } from '@/lib/cn'

interface Props {
  data: unknown
  label?: string
}

type ShapeKind = 'object-array' | 'object' | 'array' | 'primitive'

interface Shape {
  kind: ShapeKind
  count: number
  // 仅 object-array 用
  columns?: string[]
  rows?: Record<string, unknown>[]
  // object 用
  pairs?: Array<[string, unknown]>
}

function analyzeShape(data: unknown): Shape {
  if (Array.isArray(data)) {
    // object array: 每项都是 plain object (非 null, 非 Array)
    const allObj = data.length > 0 && data.every(
      (item) => item !== null && typeof item === 'object' && !Array.isArray(item),
    )
    if (allObj) {
      const cols = new Set<string>()
      const rows: Record<string, unknown>[] = []
      for (const item of data) {
        const obj = item as Record<string, unknown>
        rows.push(obj)
        for (const k of Object.keys(obj)) cols.add(k)
      }
      return { kind: 'object-array', count: data.length, columns: [...cols], rows }
    }
    return { kind: 'array', count: data.length }
  }
  if (data !== null && typeof data === 'object') {
    const pairs = Object.entries(data as Record<string, unknown>)
    return { kind: 'object', count: pairs.length, pairs }
  }
  return { kind: 'primitive', count: 0 }
}

function primitiveToCell(v: unknown): string {
  if (v === null) return 'null'
  if (v === undefined) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  try { return JSON.stringify(v) } catch { return '[unserializable]' }
}

/**
 * 切片 4: JSON 附件 first-class 渲染.
 *
 * 默认渲染折叠态:
 * - data 是 object 数组 → 渲染 markdown-like 表格 (每列是 union of keys)
 * - data 是 plain object → 渲染 key-value 列表
 * - 其他 (array of mixed / primitive) → 直接 pretty <pre>
 *
 * 顶部 "▼ JSON (N 项)" 折叠按钮
 * 展开时显示全文 JSON pretty print (覆盖 + 行号区, monospace 灰底)
 * 加 📋 复制按钮 (navigator.clipboard.writeText, 提示 1.5s "已复制")
 */
export function JsonAttachment({ data, label }: Props) {
  const [open, setOpen] = useState(false)
  const [showRaw, setShowRaw] = useState(false)
  const [copied, setCopied] = useState(false)

  const shape = useMemo(() => analyzeShape(data), [data])
  const pretty = useMemo(() => {
    try { return JSON.stringify(data, null, 2) } catch { return String(data) }
  }, [data])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pretty)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (e) {
      console.warn('[JsonAttachment] copy failed', e)
    }
  }

  // 顶部标题: label 优先, 否则按 shape 描述
  const header = label || (() => {
    if (shape.kind === 'object-array') return `JSON 表格 (${shape.count} 项)`
    if (shape.kind === 'array') return `JSON 数组 (${shape.count} 项)`
    if (shape.kind === 'object') return `JSON 对象 (${shape.count} 字段)`
    return 'JSON 值'
  })()

  return (
    <div
      className={cn(
        'w-full max-w-2xl',
        'rounded-claude-md overflow-hidden',
        'border border-claude-border dark:border-claude-borderDark',
        'bg-claude-card dark:bg-claude-cardDark',
      )}
    >
      {/* 顶栏 */}
      <div
        className={cn(
          'flex items-center gap-2 px-2.5 py-1.5',
          'border-b border-claude-borderSoft dark:border-claude-borderSoftDark',
          'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
        )}
      >
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 text-xs text-claude-text dark:text-claude-textDark hover:text-claude-accent dark:hover:text-claude-accentDark transition-colors"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <Braces className="w-3.5 h-3.5 text-claude-textSoft dark:text-claude-textSoftDark" />
          <span className="font-medium">{header}</span>
        </button>

        <div className="flex-1" />

        {open && (
          <>
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className={cn(
                'text-[11px] px-1.5 py-0.5 rounded',
                'text-claude-textSoft dark:text-claude-textSoftDark',
                'hover:bg-claude-bg dark:hover:bg-claude-bgDark',
                'transition-colors',
              )}
            >
              {showRaw ? '表格视图' : '原始 JSON'}
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className={cn(
                'inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded',
                'text-claude-textSoft dark:text-claude-textSoftDark',
                'hover:bg-claude-bg dark:hover:bg-claude-bgDark',
                'transition-colors',
              )}
              aria-label="复制 JSON"
            >
              {copied ? <Check className="w-3 h-3 text-claude-success" /> : <Copy className="w-3 h-3" />}
              {copied ? '已复制' : '复制'}
            </button>
          </>
        )}
      </div>

      {/* 主体 */}
      {open && (
        <div className="text-xs text-claude-text dark:text-claude-textDark">
          {showRaw || shape.kind === 'array' || shape.kind === 'primitive' ? (
            <pre className="px-3 py-2 font-mono text-[11px] overflow-x-auto max-h-96 bg-claude-bg dark:bg-claude-bgDark whitespace-pre">
              {pretty}
            </pre>
          ) : shape.kind === 'object-array' && shape.columns && shape.rows ? (
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-[11px]">
                <thead className="bg-claude-bg dark:bg-claude-bgDark sticky top-0">
                  <tr>
                    {shape.columns.map((col) => (
                      <th
                        key={col}
                        className="text-left font-medium px-2 py-1.5 border-b border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shape.rows.map((row, i) => (
                    <tr key={i} className="odd:bg-claude-bgSoft/40 dark:odd:bg-claude-bgSoftDark/40">
                      {shape.columns!.map((col) => (
                        <td
                          key={col}
                          className="px-2 py-1 border-b border-claude-borderSoft/60 dark:border-claude-borderSoftDark/60 align-top max-w-xs truncate font-mono"
                          title={primitiveToCell(row[col])}
                        >
                          {primitiveToCell(row[col])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : shape.kind === 'object' && shape.pairs ? (
            <dl className="divide-y divide-claude-borderSoft dark:divide-claude-borderSoftDark">
              {shape.pairs.map(([k, v]) => (
                <div key={k} className="flex gap-3 px-3 py-1.5">
                  <dt className="shrink-0 w-32 text-claude-textSoft dark:text-claude-textSoftDark truncate" title={k}>{k}</dt>
                  <dd className="flex-1 min-w-0 font-mono break-all">{primitiveToCell(v)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      )}
    </div>
  )
}
