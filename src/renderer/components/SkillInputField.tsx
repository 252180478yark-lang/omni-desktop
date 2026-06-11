import { cn } from '@/lib/cn'
import type { SkillInputDef } from '@/lib/skill-registry'
import type { AnalyticsDimensionsResult } from '@shared/types'

/**
 * 单个技能参数控件 (原 SkillPicker 内私有组件, 流内化改造时抽出复用):
 * 按 SkillInputDef.type 渲染 — sku→dimensions 下拉 (拉不到降级手填) /
 * select→options / text / textarea / number。SkillSuggestCard 的 form 态用。
 */
export function SkillInputField({ def, value, dims, onChange }: {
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
