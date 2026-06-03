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
import { AssetPerfTable } from './AssetPerfTable'
import { DeepDrilldown } from './DeepDrilldown'
import { AiAnalysisPanel } from './AiAnalysisPanel'
import { DataPanoramaPanel } from './DataPanoramaPanel'
import { cn } from '@/lib/cn'

type SubTab = 'panorama' | 'crowd' | 'product' | 'price' | 'change'

export function OperatorPanel() {
  const [sub, setSub] = useState<SubTab>('panorama')

  return (
    <div className="space-y-4">
      <AiAnalysisPanel face="operator" />
      <SubTabs value={sub} onChange={setSub} />

      {sub === 'panorama' && <DataPanoramaPanel />}

      {sub === 'crowd' && (
        <>
          <FiveAChart />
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
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <TrendChart metric="customer_price" title="客单价趋势" />
            <TrendChart metric="gmv_share_best_selling" title="爆款 GMV 占比" />
          </div>
          <div className="rounded-claude-md border border-dashed border-claude-borderSoft dark:border-claude-borderSoftDark p-4 text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
            价格带分布需价格维度数据 (单 SKU 售价分层)；当前先用客单价 + 货品结构占比近似。
            等价格抓取上线后这里换成价格带直方图。
          </div>
        </>
      )}

      {sub === 'change' && (
        <>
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
