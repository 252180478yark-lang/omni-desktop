import { useEffect, useMemo, useState } from 'react'
import { Search, Sparkles, X, AlertTriangle, Info, Play, PencilLine, Wrench } from 'lucide-react'
import { cn } from '@/lib/cn'
import { SKILL_REGISTRY, SKILL_GROUPS, type SkillDef, type SkillInputDef } from '@/lib/skill-registry'
import type { AnalyticsDimensionsResult } from '@shared/types'

interface Props {
  open: boolean
  /** thinking/tool_running 时 true: 「开始执行」禁用 (会打断当前任务), 「填入输入框」仍可用 */
  busy?: boolean
  onClose: () => void
  /** 「开始执行」: prompt 直接走 ChatLayout.universalSend */
  onRun: (prompt: string) => void
  /** 「填入输入框」: prompt 注入 InputBar 让老板再改改 */
  onDraft: (prompt: string) => void
}

/**
 * 技能选择器 (交互便捷性 Track 第 1 棒)
 *
 * 模态布局 (样式参考 CommandPalette: 遮罩 + 居中卡 + Esc 关 + claude token):
 * - 左列: 顶部搜索框 (按 name/desc/triggers 子串过滤) + 分组列表 (业务技能/快捷工具)
 * - 右栏: 选中项详情 — name/desc + costWarning 黄条 + stepNote + 参数表单
 *   (sku→dimensions 下拉 / select→options / text/textarea/number 对应控件) +
 *   底部 prompt 预览 (等宽小字可编辑, 编辑后以 textarea 内容为准) + 两按钮
 *
 * 数据流: SKILL_REGISTRY (lib/skill-registry.ts) 出清单 + buildPrompt;
 * SKU 下拉用 window.api.analytics.dimensions() (打开时拉一次, 组件内缓存).
 */
export function SkillPicker({ open, busy, onClose, onRun, onDraft }: Props) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>(SKILL_REGISTRY[0]?.id ?? '')
  const [values, setValues] = useState<Record<string, string>>({})
  // 老板手改了 prompt 预览 → 以编辑内容为准; 表单再变动时清掉重新生成
  const [promptOverride, setPromptOverride] = useState<string | null>(null)
  // SKU 下拉数据 (打开时拉一次, 组件常驻所以天然缓存)
  const [dims, setDims] = useState<AnalyticsDimensionsResult | null>(null)

  useEffect(() => {
    if (!open) return
    if (dims && dims.ok && dims.skus.length > 0) return
    // ok:false / 空列表不算缓存命中 — 每次打开重试一次 (PG 恢复后自愈);
    // 故意不依赖 dims, 避免持续失败时 setDims → effect → 再拉的无限循环
    window.api.analytics.dimensions().then(setDims).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 打开时 reset 搜索 (选中项保留, 老板常重复跑同一个技能)
  useEffect(() => {
    if (open) setQuery('')
  }, [open])

  // Esc 关 (modal 自管, 不依赖 ChatLayout 全局 hook)
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return SKILL_REGISTRY
    return SKILL_REGISTRY.filter((s) =>
      `${s.name} ${s.desc} ${s.triggers.join(' ')}`.toLowerCase().includes(q),
    )
  }, [query])

  const selected: SkillDef | undefined = SKILL_REGISTRY.find((s) => s.id === selectedId)

  /** 切换技能: 初始化参数 (required select 默认第一项, 其余留空) + 清掉手改的 prompt */
  const selectSkill = (s: SkillDef) => {
    setSelectedId(s.id)
    const init: Record<string, string> = {}
    for (const inp of s.inputs) {
      if (inp.type === 'select' && inp.required && inp.options?.length) {
        init[inp.key] = inp.options[0].value
      }
    }
    setValues(init)
    setPromptOverride(null)
  }

  const setValue = (key: string, v: string) => {
    setValues((prev) => ({ ...prev, [key]: v }))
    setPromptOverride(null)
  }

  const generatedPrompt = selected ? selected.buildPrompt(values) : ''
  const finalPrompt = (promptOverride ?? generatedPrompt).trim()
  // 老板手改了 prompt 预览 = 接管发送内容, 不再卡表单必填 (SKU 列表拉不到时的逃生口)
  const missingRequired = promptOverride != null ? [] : (selected?.inputs || []).filter(
    (i) => i.required && !(values[i.key] || '').trim(),
  )
  const canRun = !busy && !!selected && missingRequired.length === 0 && finalPrompt.length > 0
  const canDraft = !!selected && finalPrompt.length > 0

  if (!open) return null

  const handleRun = () => {
    if (!canRun) return
    onRun(finalPrompt)
    onClose()
  }
  const handleDraft = () => {
    if (!canDraft) return
    onDraft(finalPrompt)
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-4xl h-[72vh] flex flex-col rounded-claude-lg overflow-hidden',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-2xl shadow-black/30',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className={cn(
          'flex items-center gap-2 px-4 h-12 shrink-0',
          'border-b border-claude-border dark:border-claude-borderDark',
        )}>
          <Sparkles className="w-4 h-4 text-claude-accent dark:text-claude-accentDark" />
          <span className="text-sm font-medium text-claude-text dark:text-claude-textDark">技能面板</span>
          <kbd className={cn(
            'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono',
            'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
            'text-claude-textWeak dark:text-claude-textWeakDark',
            'border border-claude-border dark:border-claude-borderDark',
          )}>
            Ctrl+J
          </kbd>
          <button
            onClick={onClose}
            className="ml-auto p-1 rounded-claude-sm text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          {/* 左列: 搜索 + 分组列表 */}
          <div className={cn(
            'w-64 shrink-0 flex flex-col',
            'border-r border-claude-border dark:border-claude-borderDark',
          )}>
            <div className="p-2 border-b border-claude-border dark:border-claude-borderDark">
              <div className={cn(
                'flex items-center gap-2 px-2 py-1.5 rounded-claude-sm',
                'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
              )}>
                <Search className="w-3.5 h-3.5 text-claude-textWeak dark:text-claude-textWeakDark shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜技能…"
                  className={cn(
                    'flex-1 min-w-0 bg-transparent border-0 focus:outline-none text-sm',
                    'text-claude-text dark:text-claude-textDark',
                    'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
                  )}
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {filtered.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                  没找到匹配技能
                </div>
              )}
              {SKILL_GROUPS.map((group) => {
                const items = filtered.filter((s) => s.group === group)
                if (items.length === 0) return null
                return (
                  <div key={group} className="mb-1">
                    <div className="px-3 pt-2 pb-1 text-[10px] font-medium tracking-wide text-claude-textWeak dark:text-claude-textWeakDark">
                      {group}
                    </div>
                    {items.map((s) => {
                      const isActive = s.id === selectedId
                      return (
                        <button
                          key={s.id}
                          onClick={() => selectSkill(s)}
                          className={cn(
                            'w-full flex items-start gap-2 px-3 py-2 text-left transition-colors',
                            isActive
                              ? 'bg-claude-accentBg dark:bg-claude-accentBgDark'
                              : 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                          )}
                        >
                          {s.kind === 'skill'
                            ? <Sparkles className={cn('w-3.5 h-3.5 shrink-0 mt-0.5', isActive ? 'text-claude-accent dark:text-claude-accentDark' : 'text-claude-textSoft dark:text-claude-textSoftDark')} />
                            : <Wrench className={cn('w-3.5 h-3.5 shrink-0 mt-0.5', isActive ? 'text-claude-accent dark:text-claude-accentDark' : 'text-claude-textSoft dark:text-claude-textSoftDark')} />}
                          <div className="flex-1 min-w-0">
                            <div className={cn(
                              'text-sm truncate text-claude-text dark:text-claude-textDark',
                              isActive && 'font-medium',
                            )}>
                              {s.name}
                            </div>
                            <div className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark truncate">
                              {s.desc}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>

          {/* 右栏: 选中项详情 + 参数表单 + prompt 预览 + 按钮 */}
          <div className="flex-1 min-w-0 flex flex-col">
            {selected ? (
              <>
                <div className="flex-1 overflow-y-auto px-5 py-4">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-base font-semibold text-claude-text dark:text-claude-textDark">
                      {selected.name}
                    </span>
                    <span className={cn(
                      'px-1.5 py-0.5 rounded text-[10px] font-mono',
                      'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                      'text-claude-textWeak dark:text-claude-textWeakDark',
                    )}>
                      {selected.kind === 'skill' ? `/${selected.id}` : selected.id}
                    </span>
                  </div>
                  <p className="text-xs text-claude-textSoft dark:text-claude-textSoftDark mb-3">
                    {selected.desc}
                  </p>

                  {selected.costWarning && (
                    <div className={cn(
                      'flex items-start gap-2 px-3 py-2 mb-3 rounded-claude-sm text-xs',
                      'bg-claude-warning/10 border border-claude-warning/40 text-claude-warning',
                    )}>
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{selected.costWarning}</span>
                    </div>
                  )}
                  {selected.stepNote && (
                    <div className={cn(
                      'flex items-start gap-2 px-3 py-2 mb-3 rounded-claude-sm text-xs',
                      'bg-claude-bgSoft dark:bg-claude-bgSoftDark',
                      'text-claude-textSoft dark:text-claude-textSoftDark',
                    )}>
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{selected.stepNote}</span>
                    </div>
                  )}

                  {/* 参数表单 */}
                  {selected.inputs.length > 0 && (
                    <div className="space-y-3 mb-4">
                      {selected.inputs.map((inp) => (
                        <SkillInputField
                          key={`${selected.id}:${inp.key}`}
                          def={inp}
                          value={values[inp.key] ?? ''}
                          dims={dims}
                          onChange={(v) => setValue(inp.key, v)}
                        />
                      ))}
                    </div>
                  )}

                  {/* prompt 预览 (等宽小字可编辑, 编辑后以 textarea 内容为准) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-claude-textSoft dark:text-claude-textSoftDark">
                        将发送的 prompt（可直接改）
                      </label>
                      {promptOverride !== null && (
                        <button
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
                </div>

                {/* 底栏: busy 提示 + 校验提示 + 两按钮 */}
                <div className={cn(
                  'shrink-0 flex items-center gap-3 px-5 py-3',
                  'border-t border-claude-border dark:border-claude-borderDark',
                  'bg-claude-bgSoft/60 dark:bg-claude-bgSoftDark/60',
                )}>
                  <span className="flex-1 min-w-0 text-[11px] truncate text-claude-textWeak dark:text-claude-textWeakDark">
                    {busy
                      ? '当前有任务在跑，执行会打断它（可先「填入输入框」等会儿发）'
                      : missingRequired.length > 0
                        ? `还差必填项：${missingRequired.map((i) => i.label).join('、')}`
                        : ''}
                  </span>
                  <button
                    onClick={handleDraft}
                    disabled={!canDraft}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-sm transition-colors',
                      'border border-claude-border dark:border-claude-borderDark',
                      canDraft
                        ? 'text-claude-text dark:text-claude-textDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark'
                        : 'text-claude-textWeak cursor-not-allowed',
                    )}
                  >
                    <PencilLine className="w-3.5 h-3.5" />
                    填入输入框
                  </button>
                  <button
                    onClick={handleRun}
                    disabled={!canRun}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-claude-sm text-sm transition-all',
                      canRun
                        ? 'bg-claude-accent dark:bg-claude-accentDark text-white shadow-md hover:opacity-90'
                        : 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textWeak cursor-not-allowed',
                    )}
                  >
                    <Play className="w-3.5 h-3.5" />
                    开始执行
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-claude-textWeak dark:text-claude-textWeakDark">
                左边选一个技能
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** 单个参数控件: 按 SkillInputDef.type 渲染 (sku→dimensions 下拉 / select / text / textarea / number) */
function SkillInputField({ def, value, dims, onChange }: {
  def: SkillInputDef
  value: string
  dims: AnalyticsDimensionsResult | null
  onChange: (v: string) => void
}) {
  const fieldCls = cn(
    'w-full px-2.5 py-1.5 rounded-claude-sm text-sm',
    'bg-claude-bg dark:bg-claude-bgDark',
    'border border-claude-border dark:border-claude-borderDark',
    'text-claude-text dark:text-claude-textDark',
    'placeholder:text-claude-textWeak dark:placeholder:text-claude-textWeakDark',
    'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
  )

  let control: React.ReactNode
  if (def.type === 'sku') {
    const skus = dims?.skus || []
    // SKU 列表拉不到 (PG 不可达/空库) → 降级手填, 别把「开始执行」锁死
    control = skus.length === 0 && dims != null ? (
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="SKU 列表拉取失败，手填如 SKU-375753-0001"
        className={fieldCls}
      />
    ) : (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldCls}>
        <option value="">{dims ? '— 选 SKU —' : '加载 SKU 列表中…'}</option>
        {skus.map((s) => (
          <option key={s.sku_id} value={s.sku_id}>
            {s.sku_id}{s.name ? `｜${s.name.slice(0, 24)}` : ''}
          </option>
        ))}
      </select>
    )
  } else if (def.type === 'select') {
    control = (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldCls}>
        {!def.required && <option value="">— 不指定 —</option>}
        {(def.options || []).map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    )
  } else if (def.type === 'textarea') {
    control = (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={def.placeholder}
        rows={2}
        className={cn(fieldCls, 'resize-y')}
      />
    )
  } else {
    control = (
      <input
        type={def.type === 'number' ? 'number' : 'text'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={def.placeholder}
        className={fieldCls}
      />
    )
  }

  return (
    <div>
      <label className="block text-xs font-medium mb-1 text-claude-textSoft dark:text-claude-textSoftDark">
        {def.label}
        {def.required && <span className="text-claude-error ml-0.5">*</span>}
      </label>
      {control}
      {def.help && (
        <p className="mt-1 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">{def.help}</p>
      )}
    </div>
  )
}
