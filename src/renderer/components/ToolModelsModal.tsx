import { useEffect, useMemo, useState } from 'react'
import { X, RefreshCw, Cpu, Loader2, Save, Undo2, Pencil } from 'lucide-react'
import type { ToolModelEntry, ToolModelProviderInfo } from '@shared/types'
import { TOOL_META } from '@/lib/tool-meta'
import { cn } from '@/lib/cn'

/**
 * 工具模型配置面板 (2026-06-12)
 *
 * 每个 LLM 工具内部调用哪个 provider/model (KE catalog/tool-models REST)。
 * 保存 (PUT) 即热生效 (KE mtime 缓存, 无需重启)；「恢复默认」(DELETE) 回 KE 默认。
 * 只影响工具内部 LLM 调用 —— 不影响主大脑 (claude CLI --model, 在「🧠 主大脑」节调)。
 *
 * 布局照 BugLibraryModal: 全屏 modal 居中卡片。表格行内展开编辑:
 * provider 下拉只列 api_key_set=true 的; 切 provider 预填该 provider 的 default_chat_model。
 */

interface Props {
  open: boolean
  onClose: () => void
}

export function ToolModelsModal({ open, onClose }: Props) {
  const [tools, setTools] = useState<ToolModelEntry[]>([])
  const [providers, setProviders] = useState<ToolModelProviderInfo[]>([])
  const [defaultModel, setDefaultModel] = useState<{ provider: string; model: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // 行内编辑态 (一次只编辑一行)
  const [editing, setEditing] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    setError(null)
    const resp = await window.api.getToolModels()
    setLoading(false)
    if (resp.ok) {
      setTools(resp.tools || [])
      setProviders(resp.providers || [])
      setDefaultModel(resp.default ? { provider: resp.default.provider, model: resp.default.model } : null)
    } else {
      setError(resp.error || 'unknown')
      setTools([])
    }
  }

  useEffect(() => {
    if (!open) return
    setEditing(null)
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // provider 下拉只列已配 key 的 (api_key_set=false 的选了也调不通)
  const availableProviders = useMemo(
    () => providers.filter((p) => p.api_key_set),
    [providers],
  )

  if (!open) return null

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-4xl h-[80vh] rounded-2xl',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-2xl flex flex-col overflow-hidden',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* === 顶部 header === */}
        <div className="px-5 py-3 border-b border-claude-border dark:border-claude-borderDark flex items-center gap-3 shrink-0">
          <Cpu className="w-5 h-5 text-claude-accent dark:text-claude-accentDark" />
          <h2 className="text-base font-semibold text-claude-text dark:text-claude-textDark">
            工具模型配置
          </h2>
          <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
            {tools.length} 个 LLM 工具
            {defaultModel && ` · 默认 ${defaultModel.provider}/${defaultModel.model}`}
          </span>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => { void refresh() }}
              className="text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark p-1.5 rounded-md"
              title="刷新"
            >
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spinner-rotate')} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark p-1.5 rounded-md"
              title="关"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* === 顶部说明 === */}
        <div className="px-5 py-2 border-b border-claude-borderSoft dark:border-claude-borderSoftDark text-[11px] text-claude-textSoft dark:text-claude-textSoftDark shrink-0">
          保存即生效，影响该工具<b>内部调用的大模型</b>（卖点/圈包/分析等工具自己打的 LLM）；不影响主大脑（claude 对话模型在「设置 → 🧠 主大脑」里调）。
        </div>

        {/* === 主体: 表格 === */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {error && (
            <div className="p-4 text-xs text-claude-error">加载失败: {error}</div>
          )}
          {loading && tools.length === 0 && !error && (
            <div className="p-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark flex items-center gap-2">
              <Loader2 className="w-3 h-3 animate-spinner-rotate" />
              加载中...
            </div>
          )}
          {!loading && !error && tools.length === 0 && (
            <div className="p-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark italic">
              没拉到工具列表
            </div>
          )}
          {tools.length > 0 && (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-textSoft dark:text-claude-textSoftDark">
                <tr className="text-left">
                  <th className="px-4 py-2 font-medium">工具</th>
                  <th className="px-3 py-2 font-medium">当前模型</th>
                  <th className="px-3 py-2 font-medium">温度 / 上限</th>
                  <th className="px-3 py-2 font-medium w-[88px]">操作</th>
                </tr>
              </thead>
              <tbody>
                {tools.map((t) => (
                  <ToolModelRow
                    key={t.name}
                    entry={t}
                    providers={availableProviders}
                    editing={editing === t.name}
                    onEdit={() => setEditing(t.name)}
                    onCancel={() => setEditing(null)}
                    onSaved={() => { setEditing(null); void refresh() }}
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 单行: 显示态 + 行内展开编辑态
// ─────────────────────────────────────────────────────────────
function ToolModelRow({
  entry, providers, editing, onEdit, onCancel, onSaved,
}: {
  entry: ToolModelEntry
  providers: ToolModelProviderInfo[]
  editing: boolean
  onEdit: () => void
  onCancel: () => void
  onSaved: () => void
}) {
  const meta = TOOL_META[entry.name]
  const [provider, setProvider] = useState(entry.provider)
  const [model, setModel] = useState(entry.model)
  const [temperature, setTemperature] = useState(
    entry.temperature === null || entry.temperature === undefined ? '' : String(entry.temperature),
  )
  const [maxTokens, setMaxTokens] = useState(
    entry.max_tokens === null || entry.max_tokens === undefined ? '' : String(entry.max_tokens),
  )
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // 进入编辑态时用当前行值重置 form
  useEffect(() => {
    if (!editing) return
    setProvider(entry.provider)
    setModel(entry.model)
    setTemperature(entry.temperature === null || entry.temperature === undefined ? '' : String(entry.temperature))
    setMaxTokens(entry.max_tokens === null || entry.max_tokens === undefined ? '' : String(entry.max_tokens))
    setErr(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  // 切 provider → model 预填该 provider 的 default_chat_model
  const pickProvider = (name: string) => {
    setProvider(name)
    const p = providers.find((x) => x.name === name)
    if (p?.default_chat_model) setModel(p.default_chat_model)
  }

  const save = async () => {
    if (!provider || !model.trim()) {
      setErr('provider / model 不能为空')
      return
    }
    const temp = temperature.trim() === '' ? undefined : Number(temperature)
    const maxT = maxTokens.trim() === '' ? undefined : Number(maxTokens)
    if (temp !== undefined && (!Number.isFinite(temp) || temp < 0 || temp > 2)) {
      setErr('温度要在 0-2 之间')
      return
    }
    if (maxT !== undefined && (!Number.isFinite(maxT) || maxT <= 0)) {
      setErr('max_tokens 要是正整数')
      return
    }
    setBusy(true)
    setErr(null)
    const resp = await window.api.putToolModel({
      tool_name: entry.name,
      provider,
      model: model.trim(),
      ...(temp !== undefined ? { temperature: temp } : {}),
      ...(maxT !== undefined ? { max_tokens: Math.floor(maxT) } : {}),
    })
    setBusy(false)
    if (resp.ok) {
      onSaved()
    } else {
      setErr(resp.error || 'unknown')
    }
  }

  const restoreDefault = async () => {
    setBusy(true)
    setErr(null)
    const resp = await window.api.deleteToolModel(entry.name)
    setBusy(false)
    if (resp.ok) {
      onSaved()
    } else {
      setErr(resp.error || 'unknown')
    }
  }

  const inputCls = cn(
    'px-2 py-1 text-xs rounded-claude-sm',
    'bg-claude-bg dark:bg-claude-bgDark',
    'border border-claude-borderSoft dark:border-claude-borderSoftDark',
    'text-claude-text dark:text-claude-textDark',
    'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
  )

  return (
    <>
      <tr className="border-t border-claude-borderSoft dark:border-claude-borderSoftDark align-top">
        {/* 工具: 中文名 + 英文 mono 小字 */}
        <td className="px-4 py-2">
          <div className="text-claude-text dark:text-claude-textDark font-medium">
            {meta?.zh || entry.name}
          </div>
          <div className="font-mono text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
            {entry.name}
          </div>
        </td>
        {/* 当前模型 */}
        <td className="px-3 py-2">
          <span className="font-mono text-[11px] text-claude-text dark:text-claude-textDark">
            {entry.provider}/{entry.model}
          </span>
          {entry.overridden && (
            <span className="ml-1.5 px-1.5 py-0.5 text-[9px] rounded-full bg-claude-warning/20 text-claude-warning font-medium">
              已自定义
            </span>
          )}
        </td>
        {/* 温度 / 上限 */}
        <td className="px-3 py-2 text-claude-textSoft dark:text-claude-textSoftDark font-mono text-[11px]">
          {entry.temperature ?? '—'} / {entry.max_tokens ?? '—'}
        </td>
        {/* 操作 */}
        <td className="px-3 py-2">
          {!editing && (
            <button
              type="button"
              onClick={onEdit}
              className={cn(
                'inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm',
                'text-claude-textSoft dark:text-claude-textSoftDark',
                'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
              )}
            >
              <Pencil className="w-3 h-3" />
              修改
            </button>
          )}
        </td>
      </tr>
      {/* 行内展开编辑 */}
      {editing && (
        <tr className="bg-claude-bgSoft/60 dark:bg-claude-bgSoftDark/60">
          <td colSpan={4} className="px-4 py-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
                  provider（只列已配 key 的）
                </label>
                <select
                  value={provider}
                  onChange={(e) => pickProvider(e.target.value)}
                  className={cn(inputCls, 'min-w-[120px]')}
                >
                  {/* 当前 provider 没配 key 时也列出来 (显示现状), 但标注 */}
                  {!providers.some((p) => p.name === provider) && (
                    <option value={provider}>{provider}（未配 key）</option>
                  )}
                  {providers.map((p) => (
                    <option key={p.name} value={p.name}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
                  model
                </label>
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className={cn(inputCls, 'w-full font-mono')}
                  placeholder="模型名"
                />
              </div>
              <div>
                <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
                  温度（选填）
                </label>
                <input
                  value={temperature}
                  onChange={(e) => setTemperature(e.target.value)}
                  className={cn(inputCls, 'w-[72px]')}
                  placeholder="0-2"
                  inputMode="decimal"
                />
              </div>
              <div>
                <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
                  max_tokens（选填）
                </label>
                <input
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(e.target.value)}
                  className={cn(inputCls, 'w-[88px]')}
                  placeholder="如 8192"
                  inputMode="numeric"
                />
              </div>
              <div className="flex items-center gap-1.5 pb-0.5">
                <button
                  type="button"
                  onClick={() => { void save() }}
                  disabled={busy}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-claude-sm font-medium',
                    'bg-claude-accent dark:bg-claude-accentDark text-white hover:opacity-90',
                    busy && 'opacity-50 cursor-wait',
                  )}
                >
                  {busy ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <Save className="w-3 h-3" />}
                  保存
                </button>
                {entry.overridden && (
                  <button
                    type="button"
                    onClick={() => { void restoreDefault() }}
                    disabled={busy}
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-claude-sm',
                      'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                      'text-claude-textSoft dark:text-claude-textSoftDark',
                      'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                      busy && 'opacity-50 cursor-wait',
                    )}
                    title="删掉自定义覆盖, 回 KE 默认"
                  >
                    <Undo2 className="w-3 h-3" />
                    恢复默认
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={busy}
                  className="px-2 py-1.5 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark"
                >
                  取消
                </button>
              </div>
            </div>
            {err && <div className="mt-1.5 text-[10px] text-claude-error">保存失败: {err}</div>}
          </td>
        </tr>
      )}
    </>
  )
}
