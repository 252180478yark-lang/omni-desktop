// src/renderer/components/analysis/econ/EconPanel.tsx
//
// 经济账面 (BI 第 4 面, 2026-06-11): 汇总面板.
// 数据来自 accounting 字典 (出厂价/渠道经济账/物流运价), 与全局时间窗无关;
// 仅"毛利×销售" (EconProfitRankChart) 吃全局时间窗.
// 布局: 总览表全宽 → 左渠道对比(+成本构成) / 右物流测算器+毛利排行.
import { EconOverviewTable } from './EconOverviewTable'
import { EconChannelComparePanel } from './EconChannelComparePanel'
import { LogisticsCalculator } from './LogisticsCalculator'
import { EconProfitRankChart } from './EconProfitRankChart'

export function EconPanel() {
  return (
    <div className="space-y-4">
      <div className="text-[11px] text-claude-textWeak dark:text-claude-textWeakDark">
        经济账来自 accounting 字典（出厂价/渠道经济账/物流运价），与时间窗无关；仅"毛利×销售"吃全局时间窗
      </div>
      <EconOverviewTable />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <EconChannelComparePanel />
        <div className="space-y-4">
          <LogisticsCalculator />
          <EconProfitRankChart />
        </div>
      </div>
    </div>
  )
}
