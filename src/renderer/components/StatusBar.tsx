import { DollarSign, Clock, Wrench, ArrowDownUp, Brain } from 'lucide-react'
import type { AgentStatus, SessionStats } from '@/hooks/useAgentChat'
import { cn } from '@/lib/cn'

interface Props {
  stats: SessionStats
  status: AgentStatus
  sessionTitle?: string | null
  // 主大脑模型/effort (2026-06-12): settings 里非默认时显示小徽标, 点击打开设置
  brainModel?: string | null
  brainEffort?: string | null
  onOpenSettings?: () => void
}

const STATUS_LABEL: Record<AgentStatus, string> = {
  idle: '空闲',
  thinking: '思考中',
  tool_running: '调工具中',
  waiting_gate: '等待批复',
  done: '已完成',
}

const STATUS_DOT_COLOR: Record<AgentStatus, string> = {
  idle: 'bg-claude-textWeak dark:bg-claude-textWeakDark',
  thinking: 'bg-claude-accent dark:bg-claude-accentDark animate-claude-pulse',
  tool_running: 'bg-claude-warning animate-claude-pulse',
  waiting_gate: 'bg-claude-warning',
  done: 'bg-claude-success',
}

function formatCost(usd: number): string {
  if (usd < 0.01 && usd > 0) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(3)}`
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)}s`
  const m = s / 60
  if (m < 60) return `${m.toFixed(1)}m`
  return `${(m / 60).toFixed(1)}h`
}

function formatTokens(n: number): string {
  if (n < 1000) return n.toString()
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`
  return `${(n / 1_000_000).toFixed(2)}M`
}

/** 模型名缩写: 'claude-fable-5' → 'fable-5' (徽标紧凑) */
function shortModel(model: string): string {
  return model.replace(/^claude-/, '')
}

/**
 * 切片 3: 顶部 36px sticky 状态栏
 * 显示 session 标题 + 状态指示点 + 累计 cost/latency/tokens/tool calls
 * + 主大脑模型徽标 (settings 非默认时, 点击开设置)
 */
export function StatusBar({ stats, status, sessionTitle, brainModel, brainEffort, onOpenSettings }: Props) {
  const hasUsage = stats.totalTurns > 0
  const brainBadge = brainModel || brainEffort
    ? [brainModel ? shortModel(brainModel) : null, brainEffort].filter(Boolean).join(' · ')
    : null
  return (
    <div className="h-9 px-4 flex items-center gap-3 border-b border-claude-border dark:border-claude-borderDark bg-claude-bgSoft/80 dark:bg-claude-bgSoftDark/80 backdrop-blur-sm text-xs select-none shrink-0">
      {/* 标题 + 状态点 */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', STATUS_DOT_COLOR[status])} />
        <span className="text-claude-textSoft dark:text-claude-textSoftDark shrink-0">
          {STATUS_LABEL[status]}
        </span>
        {sessionTitle && (
          <>
            <span className="text-claude-textWeak dark:text-claude-textWeakDark">·</span>
            <span className="truncate text-claude-text dark:text-claude-textDark">
              {sessionTitle}
            </span>
          </>
        )}
        {brainBadge && (
          <button
            type="button"
            onClick={onOpenSettings}
            title={`主大脑：${brainModel || '默认模型'}${brainEffort ? ` · effort ${brainEffort}` : ''}（点击打开设置）`}
            className={cn(
              'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full shrink-0',
              'text-[10px] font-mono',
              'bg-claude-accent/10 text-claude-accent dark:text-claude-accentDark',
              'border border-claude-accent/30 hover:bg-claude-accent/20 transition-colors',
            )}
          >
            <Brain className="w-3 h-3" />
            {brainBadge}
          </button>
        )}
      </div>

      {/* 右侧统计 */}
      <div className="flex items-center gap-3 text-claude-textSoft dark:text-claude-textSoftDark shrink-0">
        {hasUsage ? (
          <>
            <span className="inline-flex items-center gap-1" title="累计费用 (USD)">
              <DollarSign className="w-3 h-3" />
              {formatCost(stats.totalCostUsd)}
            </span>
            <span className="inline-flex items-center gap-1" title="累计耗时">
              <Clock className="w-3 h-3" />
              {formatDuration(stats.totalDurationMs)}
            </span>
            <span className="inline-flex items-center gap-1" title="累计 tokens (入→出)">
              <ArrowDownUp className="w-3 h-3" />
              {formatTokens(stats.totalTokensIn)}→{formatTokens(stats.totalTokensOut)}
            </span>
          </>
        ) : (
          <span className="text-claude-textWeak dark:text-claude-textWeakDark italic">
            还没跑过任务
          </span>
        )}
        <span
          className="inline-flex items-center gap-1"
          title={`本 session 共调过 ${stats.toolCallCount} 次工具`}
        >
          <Wrench className="w-3 h-3" />
          {stats.toolCallCount}
        </span>
      </div>
    </div>
  )
}
