// src/renderer/components/analysis/DataPanoramaPanel.tsx
//
// BI 2.0 数据全景：把 14 张维表【全部升级成图表】(2026-06-04 老板要求"表格升级成图")。
// 榜单型 → DimBarChart 横向排行(数值直标+明细下钻); 分布/趋势/象限 → 专用图;
// 仅罚单(文本多、行少)保留表格。每图都带 ChartCard 壳(放大/折叠/看明细)。
import { DimBarChart } from './DimBarChart'
import { DimTableCard } from './DimTableCard'
import { PriceBandChart } from './PriceBandChart'
import { CrowdBig8Chart } from './CrowdBig8Chart'
import { CrowdTrendLines } from './CrowdTrendLines'
import { HotwordScatter } from './HotwordScatter'
import { FlowSankeyChart } from './FlowSankeyChart'
import { FlowEntryChart } from './FlowEntryChart'

export function DataPanoramaPanel() {
  return (
    <div className="space-y-5">
      {/* 选品 · 价格 */}
      <Group title="选品 · 价格">
        <PriceBandChart />
        <DimBarChart table="mvp_compete_product" title="同类竞品 GMV榜" hint="对标品 (GMV脱敏下限)"
          labelKey="comp_name" valueKey="pay_amt_lower" valueKind="amount" asOfKey="date" />
        <DimTableCard table="mvp_industry_bestseller" title="行业畅销榜" hint="赛道爆款选品 · 云图"
          where={{ dimension: 'BEST_SELLING_PRODUCT' }} limit={20}
          columns={[
            { key: 'rank', label: '#', kind: 'rank' },
            { key: 'spu_name', label: '商品', kind: 'text' },
            { key: 'display_price', label: '展示价', kind: 'amount' },
            { key: 'category_l2', label: '类目', kind: 'text' },
          ]} />
      </Group>

      {/* 人群资产 */}
      <Group title="人群资产">
        <CrowdBig8Chart />
        <CrowdTrendLines />
        <DimBarChart table="mvp_brand_keyword" title="品牌心智词" hint="消费者联想到的词 · 按联想人数"
          labelKey="keyword" valueKey="association_cnt" valueKind="int" asOfKey="date"
          subKey="search_cnt" subLabel="搜索量" subKind="int" />
      </Group>

      {/* 达人 · 直播 */}
      <Group title="达人 · 直播">
        <DimBarChart table="mvp_author_daily_metric" title="达人带货榜" hint="哪个达人带得动 · GMV"
          where={{ metric_name: 'author_pay_gmv' }} labelKey="nickname" valueKey="value" valueKind="amount" asOfKey="date" />
        <DimBarChart table="mvp_live_room_rank" title="Top直播间榜" hint="行业直播间支付榜"
          labelKey="author_name" valueKey="live_pay_amt" valueKind="amount" asOfKey="date"
          subKey="live_pay_ratio" subLabel="占比" subKind="rate" />
        <DimBarChart table="mvp_industry_author_rank" title="行业达人榜" hint="赛道带货达人 · 粉丝数"
          labelKey="author_name" valueKey="fans_num" valueKind="int" asOfKey="snapshot_date" />
      </Group>

      {/* 搜索 · 流量 */}
      <Group title="搜索 · 流量">
        <DimBarChart table="mvp_search_keyword_rank" title="搜索词榜" hint="哪些词给你引流 · 搜索GMV"
          labelKey="keyword" valueKey="pay_amt" valueKind="amount" asOfKey="stat_date_end"
          subKey="product_show_ucnt" subLabel="曝光人数" subKind="int" />
        <HotwordScatter />
        <FlowSankeyChart />
        <FlowEntryChart />
      </Group>

      {/* 服务健康 (差评原因 + 聚合 + 罚单) */}
      <Group title="服务健康">
        <DimBarChart table="mvp_negative_comment_tag" title="差评原因榜" hint="差在哪 · 按差评数"
          labelKey="tag_name" valueKey="comment_count" valueKind="int" asOfKey="date" color="#c0584b" />
        <DimBarChart table="mvp_comment_tag_agg" title="差评聚合标签" hint="哪类差评聚集"
          labelKey="tag_name" valueKey="aggr_count" valueKind="int" asOfKey="date" color="#c0584b" />
        <DimTableCard table="mvp_shop_ticket" title="平台罚单" hint="违规记录" limit={20} latestOnly={false}
          columns={[
            { key: 'violation_reason', label: '违规原因', kind: 'text' },
            { key: 'standard_ticket_type', label: '类型', kind: 'text' },
            { key: 'circumstances_level', label: '情节', kind: 'int' },
            { key: 'create_date', label: '日期', kind: 'text' },
          ]} />
      </Group>
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[12px] font-semibold text-claude-textWeak dark:text-claude-textWeakDark mb-2 pl-1">{title}</div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">{children}</div>
    </div>
  )
}
