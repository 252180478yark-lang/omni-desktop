// src/renderer/components/analysis/OperatorPanel.tsx
//
// 桌面分析面 2.0 (蓝图 §6, 2026-06-03): 操盘手面 (人群 / 产品 / 价格 / 变化).
//
// 模式隔离: 操盘手面看执行细节 — 5A 分层 / 商品榜货品结构 / 价格带 / 投后变化.
// 四个子 tab. 跟全局 range/filter 走.
import { useState } from 'react'
import { FiveAChart } from './FiveAChart'
import { RankChart } from './RankChart'
import { TrendChart } from './TrendChart'
import { KpiGrid } from './KpiGrid'
import { AssetPerfTable } from './AssetPerfTable'
import { DeepDrilldown } from './DeepDrilldown'
import { AiAnalysisPanel } from './AiAnalysisPanel'
import { DataPanoramaPanel } from './DataPanoramaPanel'
import { PriceBandChart } from './PriceBandChart'
import { CrowdBig8Chart } from './CrowdBig8Chart'
import { FlowSankeyChart } from './FlowSankeyChart'
import { cn } from '@/lib/cn'

type SubTab = 'panorama' | 'crowd' | 'product' | 'price' | 'change'

// 操盘手投放·转化诊断 KPI 条 — 蓝图 §操盘手面 ①漏斗诊断 ⑤投放ROI
const OP_DIAG_KPIS = [
  'marketing_gmv', 'ad_cost_ratio', 'ad_costed_amt',
  'show_click_rate', 'click_pay_rate', 'new_usr_pay_amt_ratio',
]
// 搜索表现 + 货品头部诊断 (落库已有标量, surface 成卡)
const OP_SEARCH_GOODS_KPIS = [
  'search_core_pay_amt', 'search_click_ratio', 'top_sku_gmv_paid',
  'top_sku_gmv_net', 'category_top_band_gmv_ratio', 'income_amt',
]

export function OperatorPanel() {
  const [sub, setSub] = useState<SubTab>('panorama')

  return (
    <div className="space-y-4">
      <AiAnalysisPanel face="operator" />
      <SubTabs value={sub} onChange={setSub} />

      {sub === 'panorama' && (
        <>
          <OpKpiSection title="投放 · 转化诊断" metrics={OP_DIAG_KPIS} />
          <OpKpiSection title="搜索 · 货品诊断" metrics={OP_SEARCH_GOODS_KPIS} />
          <DataPanoramaPanel />
        </>
      )}

      {sub === 'crowd' && (
        <>
          <FiveAChart />
          <CrowdBig8Chart />
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <TrendChart metric="asset_5a_a3" title="A3 问询人群趋势" />
            <TrendChart metric="search_sov" title="搜索声量份额" />
          </div>
        </>
      )}

      {sub === 'product' && (
        <>
          <RankChart />
          <DeepDrilldown />
        </>
      )}

      {sub === 'price' && (
        <>
          <PriceBandChart />
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <TrendChart metric="per_customer_price" title="客单价趋势" />
            <TrendChart metric="gmv_share_best_selling" title="爆款 GMV 占比" />
          </div>
        </>
      )}

      {sub === 'change' && (
        <>
          <FlowSankeyChart />
          <AssetPerfTable />
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <TrendChart metric="marketing_gmv" title="营销 GMV 趋势" />
            <TrendChart metric="ad_cost_ratio" title="广告成本占比" />
          </div>
        </>
      )}
    </div>
  )
}

// 一条带标题的操盘手 KPI 组 (投放/搜索货品诊断)
function OpKpiSection({ title, metrics }: { title: string; metrics: string[] }) {
  return (
    <div className="space-y-2">
      <div className="pl-1 text-xs font-semibold uppercase tracking-wide text-claude-textSoft dark:text-claude-textSoftDark">
        {title}
      </div>
      <KpiGrid metrics={metrics} />
    </div>
  )
}

function SubTabs({ value, onChange }: { value: SubTab; onChange: (t: SubTab) => void }) {
  const tabs: { key: SubTab; label: string }[] = [
    { key: 'panorama', label: '数据全景' },
    { key: 'crowd', label: '人群' },
    { key: 'product', label: '产品' },
    { key: 'price', label: '价格' },
    { key: 'change', label: '变化 (投后/达人)' },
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
