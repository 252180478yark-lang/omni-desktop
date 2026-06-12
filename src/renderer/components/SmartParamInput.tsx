import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/cn'
import { PARAM_PROVIDERS, type ParamOption } from '@/lib/param-providers'

/**
 * ID 类参数「智能下拉」(菜单 v3, 2026-06-12) — SkillToolCenter catalog 自动表单用。
 *
 * 行为:
 * - 焦点时经 catalog/exec 懒加载选项 (PARAM_PROVIDERS[param].call → mapOptions);
 *   静态 provider (channel/target_model) 不打 KE
 * - 输入框本身就是表单值 (始终可手输 = 天然逃生口); 输入文本同时做选项过滤
 * - 「✏️ 手动输入」切手输模式 (焦点不再弹下拉), 「▾ 下拉选」切回
 * - 刷新钮强制重拉; sku_id 联动 (formValues.sku_id 变了 → 下次打开自动重拉)
 * - 拉失败 / 选项为空 → 下拉里显示原因, 输入框照常手输 (回退不锁死)
 * - multi (kb_ids): 点选项在逗号串里 toggle, 下拉不关; 过滤词取最后一个逗号之后
 */
export function SmartParamInput({ paramName, value, error, formValues, placeholder, onChange }: {
  paramName: string
  value: string
  error?: string
  /** 同表单其他参数当前值 (sku_id 联动: 有才带进 list 调用) */
  formValues: Record<string, string>
  placeholder?: string
  onChange: (v: string) => void
}) {
  const provider = PARAM_PROVIDERS[paramName]
  const [options, setOptions] = useState<ParamOption[] | null>(provider?.staticOptions ?? null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [manual, setManual] = useState(false)
  const boxRef = useRef<HTMLDivElement | null>(null)
  // 上次加载用的 args (sku_id 联动: 表单变了 → 焦点时重拉); 晚到结果丢弃
  const lastArgsKeyRef = useRef<string | null>(null)
  const loadSeqRef = useRef(0)

  // 外点关下拉
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  if (!provider) return null  // SchemaField 只在 provider 存在时渲染本组件

  const isStatic = Boolean(provider.staticOptions)

  const load = async (force = false) => {
    if (isStatic || !provider.call || !provider.mapOptions) return
    const { tool, args } = provider.call(formValues)
    const argsKey = `${tool}:${JSON.stringify(args)}`
    if (!force && options !== null && lastArgsKeyRef.current === argsKey && !loadError) return
    const seq = ++loadSeqRef.current
    setLoading(true)
    setLoadError(null)
    try {
      const resp = await window.api.execTool({ tool_name: tool, args })
      if (loadSeqRef.current !== seq) return
      if (resp && (resp as { ok?: boolean }).ok !== false) {
        setOptions(provider.mapOptions(resp as Record<string, unknown>))
        lastArgsKeyRef.current = argsKey
      } else {
        setOptions(null)
        setLoadError(String((resp as { error?: string })?.error || 'unknown'))
      }
    } catch (e) {
      if (loadSeqRef.current === seq) {
        setOptions(null)
        setLoadError((e as Error).message)
      }
    } finally {
      if (loadSeqRef.current === seq) setLoading(false)
    }
  }

  // multi: 逗号串里 toggle; 单选: 设值 + 关下拉
  const selectedValues = provider.multi
    ? value.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    : [value.trim()].filter(Boolean)
  const pick = (v: string) => {
    if (provider.multi) {
      const next = selectedValues.includes(v)
        ? selectedValues.filter((x) => x !== v)
        : [...selectedValues, v]
      onChange(next.join(','))
    } else {
      onChange(v)
      setOpen(false)
    }
  }

  // 过滤词: multi 取最后一个逗号之后; 输入正好等于某选项值 (刚选完) → 不过滤显示全部
  const rawFilter = provider.multi
    ? (value.split(/[,，]/).pop() || '').trim().toLowerCase()
    : value.trim().toLowerCase()
  const exactPicked = (options || []).some((o) => o.value.toLowerCase() === rawFilter)
  const filtered = (options || []).filter(
    (o) => !rawFilter || exactPicked || `${o.label} ${o.value}`.toLowerCase().includes(rawFilter),
  )

  const inputCls = cn(
    'w-full px-2.5 py-1.5 text-xs rounded-claude-sm',
    'bg-claude-bg dark:bg-claude-bgDark',
    'border text-claude-text dark:text-claude-textDark',
    error ? 'border-claude-error' : 'border-claude-borderSoft dark:border-claude-borderSoftDark',
    'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
    'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
  )
  const sideBtnCls = cn(
    'shrink-0 inline-flex items-center gap-0.5 px-1.5 py-1 rounded-claude-sm text-[10px] transition-colors',
    'text-claude-textWeak dark:text-claude-textWeakDark',
    'hover:text-claude-text dark:hover:text-claude-textDark',
    'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
  )

  return (
    <div ref={boxRef} className="relative">
      <div className="flex items-center gap-1">
        <input
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            if (!manual) setOpen(true)
          }}
          onFocus={() => {
            if (manual) return
            setOpen(true)
            void load()
          }}
          placeholder={placeholder || (manual ? '手动输入' : '点开选，或直接手输过滤…')}
          className={inputCls}
        />
        {!isStatic && !manual && (
          <button
            type="button"
            title="刷新选项（重拉列表）"
            onClick={() => { setOpen(true); void load(true) }}
            className={sideBtnCls}
          >
            <RefreshCw className={cn('w-3 h-3', loading && 'animate-spin')} />
          </button>
        )}
        <button
          type="button"
          title={manual ? '切回智能下拉' : '不要下拉，纯手动输入'}
          onClick={() => { setManual(!manual); setOpen(false) }}
          className={sideBtnCls}
        >
          {manual ? <><ChevronDown className="w-3 h-3" /> 下拉选</> : <>✏️ 手动输入</>}
        </button>
      </div>

      {open && !manual && (
        <div
          className={cn(
            'absolute z-20 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-claude-sm shadow-lg',
            'bg-claude-card dark:bg-claude-cardDark',
            'border border-claude-border dark:border-claude-borderDark',
          )}
          // 防止点选项时 input 先 blur
          onMouseDown={(e) => e.preventDefault()}
        >
          {loading && (
            <div className="flex items-center gap-1.5 px-2.5 py-2 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
              <Loader2 className="w-3 h-3 animate-spin" /> 拉取选项中…
            </div>
          )}
          {!loading && loadError && (
            <div className="px-2.5 py-2 text-[11px] text-claude-error break-all">
              选项拉取失败：{loadError}
              <button type="button" onClick={() => { void load(true) }} className="ml-1 underline">重试</button>
              <span className="block mt-0.5 text-claude-textWeak dark:text-claude-textWeakDark">
                可直接在输入框手输
              </span>
            </div>
          )}
          {!loading && !loadError && options !== null && options.length === 0 && (
            <div className="px-2.5 py-2 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
              没有可选项 — 直接在输入框手输
            </div>
          )}
          {!loading && !loadError && options !== null && options.length > 0 && filtered.length === 0 && (
            <div className="px-2.5 py-2 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
              没有匹配「{rawFilter}」的选项 — 继续输入即为手填值
            </div>
          )}
          {!loading && filtered.map((o) => {
            const picked = selectedValues.includes(o.value)
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => pick(o.value)}
                className={cn(
                  'w-full flex items-center gap-1.5 px-2.5 py-1.5 text-left transition-colors',
                  'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                )}
              >
                {provider.multi && (
                  <span className={cn(
                    'w-3 h-3 shrink-0 rounded-sm border inline-flex items-center justify-center',
                    picked
                      ? 'bg-claude-accent dark:bg-claude-accentDark border-transparent'
                      : 'border-claude-borderSoft dark:border-claude-borderSoftDark',
                  )}>
                    {picked && <Check className="w-2.5 h-2.5 text-white" />}
                  </span>
                )}
                <span className="flex-1 min-w-0 truncate text-[11px] text-claude-text dark:text-claude-textDark">
                  {o.label}
                </span>
                {!o.label.includes(o.value) && (
                  <span className="shrink-0 text-[9.5px] font-mono text-claude-textWeak dark:text-claude-textWeakDark">
                    {o.value.slice(0, 8)}
                  </span>
                )}
                {!provider.multi && picked && (
                  <Check className="w-3 h-3 shrink-0 text-claude-accent dark:text-claude-accentDark" />
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
