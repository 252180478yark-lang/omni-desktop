// src/renderer/components/analysis/BossPanel.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 老板面 (经营状况 / 趋势 / 问题).
//
// 模式隔离: 老板面只看大盘经营 — KPI 单值卡 (含同行分位) / 趋势 / 漏斗 / 异动 / AI 分析.
// 不掺操盘手细节 (人群/货品结构/价格). 三个子 tab: 经营状况 / 趋势 / 问题.
import { useState } from 'react'
import { KpiGrid } from './KpiGrid'
import { TrendChart } from './TrendChart'
import { FunnelChart } from './FunnelChart'
import { DeepDrilldown } from './DeepDrilldown'
import { AiAnalysisPanel } from './AiAnalysisPanel'
import { AnomalyCards } from './AnomalyCards'
import { ProposalsInbox } from './ProposalsInbox'
import { cn } from '@/lib/cn'
import type {
  AnomalyCard, AnalyticsExplainResult, ProposalCard,
} from '@shared/types'

// 老板面核心 KPI (经营状况单值卡)
const BOSS_KPIS = [
  'gmv_paid', 'buyer_count', 'pay_conversion', 'experience_score',
  'product_click_uv', 'product_show_uv', 'asset_5a_total', 'industry_rank',
]

type SubTab = 'status' | 'trend' | 'problem'

interface Props {
  anomalies: AnomalyCard[]
  anomaliesLoading: boolean
  proposals: ProposalCard[]
  proposalsLoading: boolean
  onMarkHandled: (id: number) => Promise<void>
  onMarkExpected: (id: number, reason: string, days: number) => Promise<void>
  onExplain: (id: number) => Promise<AnalyticsExplainResult>
  onResolve: (id: string, action: 'accept' | 'ignore' | 'snooze', snoozeDays?: number) => Promise<void>
}

export function BossPanel(props: Props) {
  const [sub, setSub] = useState<SubTab>('status')
  // 趋势图聚焦的指标 (KPI 卡点了哪个就画哪个)
  const [trendMetric, setTrendMetric] = useState('gmv_paid')

  return (
    <div className="space-y-4">
      <SubTabs value={sub} onChange={setSub} />

      {sub === 'status' && (
        <>
          <KpiGrid
            metrics={BOSS_KPIS}
            activeMetric={trendMetric}
            onPick={(m) => { setTrendMetric(m); setSub('trend') }}
          />
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <TrendChart metric={trendMetric} />
            <FunnelChart />
          </div>
          <AiAnalysisPanel />
        </>
      )}

      {sub === 'trend' && (
        <>
          <KpiGrid
            metrics={BOSS_KPIS}
            activeMetric={trendMetric}
            onPick={(m) => setTrendMetric(m)}
          />
          <TrendChart metric={trendMetric} />
          <DeepDrilldown />
        </>
      )}

      {sub === 'problem' && (
        <>
          <FunnelChart />
          <section>
            <SectionHeader title="异动卡片" count={props.anomalies.length} suffix="条待处理" />
            <AnomalyCards
              anomalies={props.anomalies}
              loading={props.anomaliesLoading}
              onMarkHandled={props.onMarkHandled}
              onMarkExpected={props.onMarkExpected}
              onExplain={props.onExplain}
            />
          </section>
          <section>
            <SectionHeader title="改进建议 (分析侧)" count={props.proposals.length} suffix="条待拍板" />
            <ProposalsInbox
              proposals={props.proposals}
              loading={props.proposalsLoading}
              onResolve={props.onResolve}
            />
          </section>
        </>
      )}
    </div>
  )
}

function SubTabs({ value, onChange }: { value: SubTab; onChange: (t: SubTab) => void }) {
  const tabs: { key: SubTab; label: string }[] = [
    { key: 'status', label: '经营状况' },
    { key: 'trend', label: '趋势' },
    { key: 'problem', label: '问题' },
  ]
  return (
    <div className="inline-flex rounded-claude-md border border-claude-borderSoft dark:border-claude-borderSoftDark overflow-hidden">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={cn(
            'px-3 py-1.5 text-[12px] transition-colors',
            value === t.key
              ? 'bg-claude-bgSoft dark:bg-claude-bgSoftDark text-claude-text dark:text-claude-textDark font-medium'
              : 'text-claude-textWeak dark:text-claude-textWeakDark hover:text-claude-text dark:hover:text-claude-textDark',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

function SectionHeader({ title, count, suffix }: { title: string; count: number; suffix: string }) {
  return (
    <div className="flex items-center gap-2 mb-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-claude-textSoft dark:text-claude-textSoftDark">{title}</h3>
      {count > 0 && <span className="text-[10px] text-claude-textWeak dark:text-claude-textWeakDark">{count} {suffix}</span>}
    </div>
  )
}
