// src/renderer/components/analysis/AiAnalysisPanel.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): AI 综合经营分析面板.
//
// 读 KE REST (sibling agent 出, IPC analytics.aiAnalysis). 结构化时分层展示
// (观察 observation / 假设 hypothesis / 建议 recommendation), 每节可展开证据.
// KE 未就绪 (404) / 连不上 → fail-open 降级提示, 不崩.
import { useState, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Sparkles, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react'
import type { AnalyticsAiAnalysisResult, AiAnalysisSection } from '@shared/types'
import { useAnalyticsControls } from '@/hooks/useAnalyticsControls'
import { cn } from '@/lib/cn'

const LAYER_META: Record<string, { label: string; color: string }> = {
  observation: { label: '观察', color: 'text-claude-success border-claude-success/40 bg-claude-success/10' },
  hypothesis: { label: '假设', color: 'text-claude-accent border-claude-accent/40 bg-claude-accent/10' },
  recommendation: { label: '建议', color: 'text-claude-warning border-claude-warning/40 bg-claude-warning/10' },
  other: { label: '其它', color: 'text-claude-textWeak border-claude-borderSoft bg-claude-bgSoft' },
}

export function AiAnalysisPanel({ face = 'owner' }: { face?: 'owner' | 'operator' } = {}) {
  const { queryArg } = useAnalyticsControls()
  const [result, setResult] = useState<AnalyticsAiAnalysisResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [focus, setFocus] = useState('')

  const run = useCallback(() => {
    setLoading(true)
    window.api.analytics
      .aiAnalysis({ range: queryArg.range, filter: queryArg.filter, focus: focus || undefined, face })
      .then(setResult)
      .catch((e) => setResult({ ok: false, error: 'error', detail: (e as Error).message }))
      .finally(() => setLoading(false))
  }, [queryArg, focus, face])

  return (
    <div className="rounded-claude-lg border border-claude-border dark:border-claude-borderDark bg-claude-card dark:bg-claude-cardDark">
      <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-claude-border dark:border-claude-borderDark">
        <Sparkles className="w-4 h-4 text-claude-accent dark:text-claude-accentDark" />
        <h3 className="text-sm font-semibold text-claude-text dark:text-claude-textDark">
          {face === 'operator' ? 'AI 投放选品建议' : 'AI 综合经营分析'}
        </h3>
        <span className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">分层 · 观察/假设/建议</span>
        <input
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          placeholder="本次关注点 (可选)"
          className="ml-auto w-44 px-2 py-1 text-[11px] rounded border border-claude-borderSoft dark:border-claude-borderSoftDark bg-claude-bg dark:bg-claude-bgDark text-claude-text dark:text-claude-textDark"
        />
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-claude-md bg-claude-accent text-white disabled:opacity-50"
        >
          <RefreshCw className={cn('w-3 h-3', loading && 'animate-spin')} />
          {loading ? '分析中' : '生成分析'}
        </button>
      </div>
      <div className="p-3.5">
        {!result && !loading && (
          <div className="text-[12px] text-claude-textWeak dark:text-claude-textWeakDark py-6 text-center">
            点「生成分析」让 AI 按当前时间窗 + 维度出一份综合经营分析
          </div>
        )}
        {loading && !result && (
          <div className="text-[12px] text-claude-textWeak dark:text-claude-textWeakDark py-6 text-center">AI 分析中，约 10-30s...</div>
        )}
        {result && !result.ok && (
          <div className="rounded-claude-md border border-claude-warning/40 bg-claude-warning/10 px-3 py-2 text-[11px] text-claude-warning">
            {result.error === 'not_ready'
              ? (result.detail || 'AI 综合分析功能还没上线（另一 agent 在加），稍后再试')
              : `分析失败：${result.detail || result.error}`}
          </div>
        )}
        {result?.ok && result.sections && result.sections.length > 0 && (
          <div className="space-y-2">
            {result.sections.map((s, i) => <SectionCard key={i} section={s} />)}
          </div>
        )}
        {result?.ok && (!result.sections || result.sections.length === 0) && result.markdown && (
          <div className="prose prose-sm dark:prose-invert max-w-none text-claude-text dark:text-claude-textDark prose-headings:text-claude-text dark:prose-headings:text-claude-textDark prose-strong:text-claude-text dark:prose-strong:text-claude-textDark">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{result.markdown}</ReactMarkdown>
          </div>
        )}
        {result?.ok && (!result.sections || result.sections.length === 0) && !result.markdown && (
          <div className="text-[12px] text-claude-textWeak dark:text-claude-textWeakDark py-4 text-center">AI 返回为空</div>
        )}
      </div>
    </div>
  )
}

function SectionCard({ section }: { section: AiAnalysisSection }) {
  const [open, setOpen] = useState(false)
  const meta = LAYER_META[section.layer] || LAYER_META.other
  return (
    <div className="rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark p-2.5">
      <div className="flex items-center gap-2">
        <span className={cn('px-1.5 py-0.5 rounded-full text-[10px] border', meta.color)}>{meta.label}</span>
        <span className="text-[12px] font-medium text-claude-text dark:text-claude-textDark">{section.title}</span>
      </div>
      <div className="mt-1.5 prose prose-sm dark:prose-invert max-w-none text-[12px] text-claude-textSoft dark:text-claude-textSoftDark prose-strong:text-claude-text dark:prose-strong:text-claude-textDark">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{section.body}</ReactMarkdown>
      </div>
      {section.evidence && section.evidence.length > 0 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-1 text-[11px] text-claude-accent dark:text-claude-accentDark hover:underline"
          >
            {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            证据 ({section.evidence.length})
          </button>
          {open && (
            <ul className="mt-1 ml-4 list-disc text-[11px] text-claude-textWeak dark:text-claude-textWeakDark space-y-0.5">
              {section.evidence.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
