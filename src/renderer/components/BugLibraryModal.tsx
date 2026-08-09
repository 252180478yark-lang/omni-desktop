import { useEffect, useState } from 'react'
import {
  X, RefreshCw, Bug, Check, AlertTriangle, Loader2, Edit3, Save, XCircle,
} from 'lucide-react'
import type { BugRecord, BugTag, IpcUpdateBugArg } from '@shared/types'
import { cn } from '@/lib/cn'

/**
 * Bug 记忆库 phase A+ (2026-05-28)
 *
 * 全屏 modal: 左侧列出所有 bug (toggle 只看未修/全部) + tag 多选过滤,
 * 右侧详情 (老板能编辑 root_cause/fix_recipe 或标已修).
 *
 * 老板用法:
 * - 点 sidebar 🐛 入口 → 弹这个 modal
 * - 看历史 bug, 检索同模式; 改完代码点 "标已修" 让它从 inject 摘要里消失
 * - 改 root_cause / fix_recipe → 下次 Claude inject 时拿更精准提示
 */

const TAG_LABELS: Record<BugTag, string> = {
  ui: 'UI',
  ipc: 'IPC',
  ke: 'KE',
  claude: 'Claude',
  electron: 'Electron',
  data: '数据',
  other: '其他',
}

interface Props {
  open: boolean
  onClose: () => void
}

export function BugLibraryModal({ open, onClose }: Props) {
  const [bugs, setBugs] = useState<BugRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [unfixedOnly, setUnfixedOnly] = useState(true)
  const [filterTags, setFilterTags] = useState<BugTag[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const refresh = async () => {
    setLoading(true)
    setError(null)
    const resp = await window.api.listBugs({
      unfixed_only: unfixedOnly,
      tags: filterTags.length > 0 ? filterTags : undefined,
      limit: 200,
    })
    setLoading(false)
    if (resp.ok) {
      setBugs(resp.bugs || [])
    } else {
      setError(resp.error || 'unknown')
      setBugs([])
    }
  }

  useEffect(() => {
    if (!open) return
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, unfixedOnly, filterTags.join(',')])

  if (!open) return null

  const selected = bugs.find((b) => b.bug_id === selectedId) || null

  const toggleFilterTag = (t: BugTag) => {
    setFilterTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-5xl h-[80vh] rounded-2xl',
          'bg-claude-card dark:bg-claude-cardDark',
          'border border-claude-border dark:border-claude-borderDark',
          'shadow-2xl flex flex-col overflow-hidden',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* === 顶部 header === */}
        <div className="px-5 py-3 border-b border-claude-border dark:border-claude-borderDark flex items-center gap-3 shrink-0">
          <Bug className="w-5 h-5 text-claude-accent dark:text-claude-accentDark" />
          <h2 className="text-base font-semibold text-claude-text dark:text-claude-textDark">
            Bug 库
          </h2>
          <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
            {bugs.length} 条 · 修了再犯就给老板递锅
          </span>

          <div className="ml-auto flex items-center gap-3">
            {/* unfixed / all toggle */}
            <div className="inline-flex rounded-claude-sm border border-claude-borderSoft dark:border-claude-borderSoftDark overflow-hidden">
              <button
                type="button"
                onClick={() => setUnfixedOnly(true)}
                className={cn(
                  'px-2.5 py-1 text-[11px]',
                  unfixedOnly
                    ? 'bg-claude-accent dark:bg-claude-accentDark text-white'
                    : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                )}
              >
                只看未修
              </button>
              <button
                type="button"
                onClick={() => setUnfixedOnly(false)}
                className={cn(
                  'px-2.5 py-1 text-[11px]',
                  !unfixedOnly
                    ? 'bg-claude-accent dark:bg-claude-accentDark text-white'
                    : 'text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                )}
              >
                全部
              </button>
            </div>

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

        {/* === Tag 过滤栏 === */}
        <div className="px-5 py-2 border-b border-claude-borderSoft dark:border-claude-borderSoftDark flex flex-wrap items-center gap-1 shrink-0">
          <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark mr-1">
            tag 过滤:
          </span>
          {(Object.keys(TAG_LABELS) as BugTag[]).map((t) => {
            const active = filterTags.includes(t)
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleFilterTag(t)}
                className={cn(
                  'px-2 py-0.5 text-[10px] rounded-full border transition-colors',
                  active
                    ? 'bg-claude-accent dark:bg-claude-accentDark text-white border-claude-accent dark:border-claude-accentDark'
                    : 'bg-claude-bg dark:bg-claude-bgDark border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark hover:border-claude-accent dark:hover:border-claude-accentDark',
                )}
              >
                {TAG_LABELS[t]}
              </button>
            )
          })}
          {filterTags.length > 0 && (
            <button
              type="button"
              onClick={() => setFilterTags([])}
              className="ml-2 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark underline hover:text-claude-text dark:hover:text-claude-textDark"
            >
              清空
            </button>
          )}
        </div>

        {/* === 主体: 左列表 + 右详情 === */}
        <div className="flex-1 flex min-h-0">
          {/* 左: bug list */}
          <div className="w-[360px] shrink-0 border-r border-claude-border dark:border-claude-borderDark overflow-y-auto">
            {error && (
              <div className="p-4 text-xs text-claude-error">
                加载失败: {error}
              </div>
            )}
            {!loading && !error && bugs.length === 0 && (
              <div className="p-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark italic">
                {unfixedOnly ? '当前没未修 bug · 干得不错' : '还没记过 bug'}
              </div>
            )}
            {loading && bugs.length === 0 && (
              <div className="p-4 text-xs text-claude-textWeak dark:text-claude-textWeakDark flex items-center gap-2">
                <Loader2 className="w-3 h-3 animate-spinner-rotate" />
                加载中...
              </div>
            )}
            {bugs.map((b) => (
              <BugListItem
                key={b.bug_id}
                bug={b}
                active={selectedId === b.bug_id}
                onClick={() => setSelectedId(b.bug_id)}
              />
            ))}
          </div>

          {/* 右: bug detail */}
          <div className="flex-1 overflow-y-auto min-w-0">
            {selected ? (
              <BugDetail
                key={selected.bug_id}
                bug={selected}
                onUpdated={(updated) => {
                  setBugs((prev) =>
                    prev.map((x) => (x.bug_id === updated.bug_id ? updated : x)),
                  )
                }}
                onRefresh={() => { void refresh() }}
              />
            ) : (
              <div className="p-6 text-sm text-claude-textWeak dark:text-claude-textWeakDark italic">
                左侧选一条看详情
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// 左列 item
// ─────────────────────────────────────────────────────────────
function BugListItem({
  bug, active, onClick,
}: { bug: BugRecord; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full px-3 py-2.5 text-left border-b border-claude-borderSoft dark:border-claude-borderSoftDark',
        'transition-colors',
        active
          ? 'bg-claude-accentBg dark:bg-claude-accentBgDark'
          : 'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
      )}
    >
      <div className="flex items-start gap-2">
        {bug.fix_applied ? (
          <Check className="w-3.5 h-3.5 text-claude-success shrink-0 mt-0.5" strokeWidth={3} />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5 text-claude-warning shrink-0 mt-0.5" />
        )}
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium text-claude-text dark:text-claude-textDark truncate">
            {bug.title || '(无标题)'}
          </div>
          <div className="text-[10.5px] text-claude-textSoft dark:text-claude-textSoftDark mt-0.5 line-clamp-2">
            {bug.symptom || ''}
          </div>
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            {(bug.tags || []).slice(0, 3).map((t) => (
              <span
                key={t}
                className="px-1.5 py-0.5 text-[9px] rounded-full bg-claude-bg dark:bg-claude-bgDark border border-claude-borderSoft dark:border-claude-borderSoftDark text-claude-textSoft dark:text-claude-textSoftDark"
              >
                {TAG_LABELS[t] || t}
              </span>
            ))}
            {bug.occurrences > 1 && (
              <span className="px-1.5 py-0.5 text-[9px] rounded-full bg-claude-error/15 text-claude-error font-medium">
                ×{bug.occurrences}
              </span>
            )}
            <span className="ml-auto text-[9px] text-claude-textWeak dark:text-claude-textWeakDark">
              {relativeTime(bug.last_seen)}
            </span>
          </div>
        </div>
      </div>
    </button>
  )
}

// ─────────────────────────────────────────────────────────────
// 右侧详情 + 编辑
// ─────────────────────────────────────────────────────────────
function BugDetail({
  bug, onUpdated, onRefresh,
}: { bug: BugRecord; onUpdated: (b: BugRecord) => void; onRefresh: () => void }) {
  const [editing, setEditing] = useState(false)
  const [rootCause, setRootCause] = useState(bug.root_cause || '')
  const [fixRecipe, setFixRecipe] = useState(bug.fix_recipe || '')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  // bug 切换时重置 form
  useEffect(() => {
    setEditing(false)
    setRootCause(bug.root_cause || '')
    setFixRecipe(bug.fix_recipe || '')
    setSaveError(null)
  }, [bug.bug_id])

  const save = async (patch: Partial<IpcUpdateBugArg>) => {
    setSaving(true)
    setSaveError(null)
    const resp = await window.api.updateBug({ bug_id: bug.bug_id, ...patch })
    setSaving(false)
    if (resp.ok && resp.bug) {
      onUpdated(resp.bug)
      setEditing(false)
    } else {
      setSaveError(resp.error || 'unknown')
    }
  }

  const markFixed = () => {
    void save({ fix_applied: true }).then(onRefresh)
  }
  const markUnfixed = () => {
    void save({ fix_applied: false }).then(onRefresh)
  }
  const saveEdits = () => {
    void save({
      root_cause: rootCause.trim() || undefined,
      fix_recipe: fixRecipe.trim() || undefined,
    })
  }

  return (
    <div className="p-5 space-y-4">
      {/* === 顶部 title + 状态 === */}
      <div>
        <div className="flex items-start gap-2">
          {bug.fix_applied ? (
            <Check className="w-4 h-4 text-claude-success shrink-0 mt-1" strokeWidth={3} />
          ) : (
            <AlertTriangle className="w-4 h-4 text-claude-warning shrink-0 mt-1" />
          )}
          <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark flex-1">
            {bug.title}
          </h3>
          <div className="flex items-center gap-1.5">
            {bug.fix_applied ? (
              <button
                type="button"
                onClick={markUnfixed}
                disabled={saving}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm border',
                  'border-claude-borderSoft dark:border-claude-borderSoftDark',
                  'text-claude-textSoft dark:text-claude-textSoftDark',
                  'hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark',
                  saving && 'opacity-50 cursor-wait',
                )}
                title="改回未修"
              >
                <XCircle className="w-3 h-3" />
                改回未修
              </button>
            ) : (
              <button
                type="button"
                onClick={markFixed}
                disabled={saving}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm font-medium',
                  'bg-claude-success/20 text-claude-success',
                  'border border-claude-success/30',
                  'hover:bg-claude-success/30',
                  saving && 'opacity-50 cursor-wait',
                )}
                title="标已修, 不再 inject 给 Claude"
              >
                {saving ? <Loader2 className="w-3 h-3 animate-spinner-rotate" /> : <Check className="w-3 h-3" strokeWidth={3} />}
                标已修
              </button>
            )}
          </div>
        </div>
        <div className="mt-1.5 flex items-center gap-3 text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">
          <span title={`Bug ID: ${bug.bug_id}`}>#{bug.bug_id.slice(0, 8)}</span>
          <span>·</span>
          <span>occurrences ×{bug.occurrences}</span>
          <span>·</span>
          <span>first {relativeTime(bug.first_seen)}</span>
          <span>·</span>
          <span>last {relativeTime(bug.last_seen)}</span>
          {(bug.tags || []).length > 0 && (
            <>
              <span>·</span>
              <span className="flex items-center gap-1">
                {(bug.tags || []).map((t) => (
                  <span
                    key={t}
                    className="px-1.5 py-0.5 text-[9px] rounded-full bg-claude-bgSoft dark:bg-claude-bgSoftDark"
                  >
                    {TAG_LABELS[t] || t}
                  </span>
                ))}
              </span>
            </>
          )}
        </div>
      </div>

      {/* === 症状 === */}
      <section>
        <div className="text-[10px] uppercase tracking-wide text-claude-textWeak dark:text-claude-textWeakDark font-medium mb-1">
          症状
        </div>
        <div className="text-xs text-claude-text dark:text-claude-textDark whitespace-pre-wrap leading-relaxed">
          {bug.symptom}
        </div>
      </section>

      {/* === 触发条件 === */}
      {bug.trigger_conditions && (
        <section>
          <div className="text-[10px] uppercase tracking-wide text-claude-textWeak dark:text-claude-textWeakDark font-medium mb-1">
            触发条件
          </div>
          <div className="text-xs text-claude-text dark:text-claude-textDark whitespace-pre-wrap leading-relaxed">
            {bug.trigger_conditions}
          </div>
        </section>
      )}

      {/* === root_cause + fix_recipe (可编辑) === */}
      <section className="border-t border-claude-borderSoft dark:border-claude-borderSoftDark pt-3">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[10px] uppercase tracking-wide text-claude-textWeak dark:text-claude-textWeakDark font-medium">
            root_cause / fix_recipe (Claude 下次 inject 用)
          </div>
          {editing ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setEditing(false)
                  setRootCause(bug.root_cause || '')
                  setFixRecipe(bug.fix_recipe || '')
                  setSaveError(null)
                }}
                disabled={saving}
                className="text-[11px] text-claude-textSoft dark:text-claude-textSoftDark hover:text-claude-text dark:hover:text-claude-textDark"
              >
                取消
              </button>
              <button
                type="button"
                onClick={saveEdits}
                disabled={saving}
                className={cn(
                  'inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm font-medium',
                  'bg-claude-accent dark:bg-claude-accentDark text-white',
                  'hover:opacity-90',
                  saving && 'opacity-50 cursor-wait',
                )}
              >
                {saving ? (
                  <Loader2 className="w-3 h-3 animate-spinner-rotate" />
                ) : (
                  <Save className="w-3 h-3" />
                )}
                保存
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-claude-sm text-claude-textSoft dark:text-claude-textSoftDark hover:bg-claude-bgSoft dark:hover:bg-claude-bgSoftDark"
            >
              <Edit3 className="w-3 h-3" />
              编辑
            </button>
          )}
        </div>

        {saveError && (
          <div className="text-[10px] text-claude-error mb-2">保存失败: {saveError}</div>
        )}

        {editing ? (
          <>
            <div>
              <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
                root_cause (这 bug 本质是啥)
              </label>
              <textarea
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                rows={3}
                className={cn(
                  'w-full px-2 py-1.5 text-xs rounded-claude-sm resize-y',
                  'bg-claude-bg dark:bg-claude-bgDark',
                  'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                  'text-claude-text dark:text-claude-textDark',
                  'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
                )}
              />
            </div>
            <div className="mt-2">
              <label className="block text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-1">
                fix_recipe (下次咋绕)
              </label>
              <textarea
                value={fixRecipe}
                onChange={(e) => setFixRecipe(e.target.value)}
                rows={3}
                className={cn(
                  'w-full px-2 py-1.5 text-xs rounded-claude-sm resize-y',
                  'bg-claude-bg dark:bg-claude-bgDark',
                  'border border-claude-borderSoft dark:border-claude-borderSoftDark',
                  'text-claude-text dark:text-claude-textDark',
                  'focus:outline-none focus:border-claude-accent dark:focus:border-claude-accentDark',
                )}
              />
            </div>
          </>
        ) : (
          <>
            <div className="mb-2">
              <div className="text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-0.5">
                root_cause
              </div>
              <div className="text-xs text-claude-text dark:text-claude-textDark whitespace-pre-wrap leading-relaxed">
                {bug.root_cause || (
                  <span className="text-claude-textWeak dark:text-claude-textWeakDark italic">
                    (空 — 老板填一下下次 Claude inject 时能更精准避坑)
                  </span>
                )}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-claude-textSoft dark:text-claude-textSoftDark mb-0.5">
                fix_recipe
              </div>
              <div className="text-xs text-claude-text dark:text-claude-textDark whitespace-pre-wrap leading-relaxed">
                {bug.fix_recipe || (
                  <span className="text-claude-textWeak dark:text-claude-textWeakDark italic">
                    (空)
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// utils
// ─────────────────────────────────────────────────────────────
function relativeTime(iso: string): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  const min = diff / 60000
  if (min < 1) return '刚刚'
  if (min < 60) return `${Math.floor(min)}分前`
  const h = min / 60
  if (h < 24) return `${Math.floor(h)}小时前`
  const d = h / 24
  if (d < 2) return '昨天'
  if (d < 7) return `${Math.floor(d)}天前`
  const date = new Date(iso)
  return `${date.getMonth() + 1}/${date.getDate()}`
}
