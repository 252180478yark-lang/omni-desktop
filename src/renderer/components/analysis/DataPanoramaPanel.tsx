// src/renderer/components/analysis/DataPanoramaPanel.tsx
//
// BI 2.0 数据全景：把昨夜接的 14 张维表用 DimTableCard 一次性 surface 出来。
// 分组展示：选品/价格 · 人群 · 达人直播 · 搜索内容 · 竞品行业 · 服务健康。
import { DimTableCard } from './DimTableCard'

export function DataPanoramaPanel() {
  return (
    <div className="space-y-5">
      {/* 选品 / 价格 */}
      <Group title="选品 · 价格">
        <DimTableCard table="mvp_industry_bestseller" title="行业畅销/新品榜" hint="竞品在卖什么"
          where={{ dimension: 'BEST_SELLING_PRODUCT' }} limit={20}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'spu_name', label: '商品', kind: 'text' },
            { key: 'display_price', label: '展示价', kind: 'amount' },
            { key: 'category_l2', label: '类目', kind: 'text' },
          ]} />
        <DimTableCard table="mvp_price_band_product" title="价格带竞品池" hint="同价格带对手商品 (GMV脱敏区间)" limit={20}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'product_name', label: '竞品', kind: 'text' },
            { key: 'gmv_lower_yuan', label: 'GMV下限', kind: 'amount' },
            { key: 'gmv_upper_yuan', label: 'GMV上限', kind: 'amount' },
          ]} />
        <DimTableCard table="mvp_compete_product" title="同类竞品" hint="你的对标品" limit={20}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'comp_name', label: '竞品', kind: 'text' },
            { key: 'pay_amt_lower', label: 'GMV下限', kind: 'amount' },
            { key: 'pay_amt_upper', label: 'GMV上限', kind: 'amount' },
          ]} />
      </Group>

      {/* 人群 */}
      <Group title="人群资产">
        <DimTableCard table="mvp_crowd_big8_profile" title="八大人群×5A (本店)" hint="哪类人在哪个5A阶段" limit={60}
          where={{ profile_type: 'self' }}
          columns={[
            { key: 'stage_idx', label: '5A阶段', kind: 'int' },
            { key: 'big8_name', label: '八大人群', kind: 'text' },
            { key: 'cover_cnt', label: '覆盖人数', kind: 'int' },
            { key: 'cover_pct', label: '占比', kind: 'rate' },
          ]} />
        <DimTableCard table="mvp_brand_keyword" title="品牌心智词" hint="消费者联想到的词" limit={30}
          columns={[
            { key: 'keyword', label: '心智词', kind: 'text' },
            { key: 'association_cnt', label: '联想人数', kind: 'int' },
            { key: 'content_cnt', label: '内容数', kind: 'int' },
            { key: 'search_cnt', label: '搜索量', kind: 'int' },
          ]} />
      </Group>

      {/* 达人 / 直播 */}
      <Group title="达人 · 直播">
        <DimTableCard table="mvp_author_daily_metric" title="达人带货榜 (GMV)" hint="哪个达人带得动" limit={30}
          where={{ metric_name: 'author_pay_gmv' }}
          columns={[
            { key: 'nickname', label: '达人', kind: 'text' },
            { key: 'value', label: '带货GMV', kind: 'amount' },
          ]} />
        <DimTableCard table="mvp_live_room_rank" title="Top直播间榜" hint="行业直播间支付榜" limit={20}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'author_name', label: '直播间', kind: 'text' },
            { key: 'live_pay_amt', label: '支付金额', kind: 'amount' },
            { key: 'live_pay_ratio', label: '占比', kind: 'rate' },
          ]} />
        <DimTableCard table="mvp_industry_author_rank" title="行业达人榜" hint="赛道带货达人" limit={30}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'author_name', label: '达人', kind: 'text' },
            { key: 'fans_num', label: '粉丝数', kind: 'int' },
            { key: 'main_category', label: '主营', kind: 'text' },
          ]} />
      </Group>

      {/* 搜索 / 流量 */}
      <Group title="搜索 · 流量">
        <DimTableCard table="mvp_search_keyword_rank" title="搜索词榜" hint="哪些词给你引流" limit={30}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'keyword', label: '搜索词', kind: 'text' },
            { key: 'pay_amt', label: '搜索GMV', kind: 'amount' },
            { key: 'product_show_ucnt', label: '曝光人数', kind: 'int' },
          ]} />
        <DimTableCard table="mvp_realtime_hotword" title="实时热词机会" hint="该抢哪些冒头词" limit={30}
          columns={[
            { key: 'rank', label: '排名', kind: 'rank' },
            { key: 'keyword', label: '热词', kind: 'text' },
            { key: 'opportunity_score', label: '机会分', kind: 'int' },
            { key: 'search_index', label: '搜索指数', kind: 'int' },
          ]} />
        <DimTableCard table="mvp_flow_source_metric" title="自家流量来源 (支付人数)" hint="GMV从哪个源来" limit={20}
          where={{ entity_type: 'self_channel', metric_name: 'pay_ucnt' }}
          columns={[
            { key: 'source_channel_name', label: '流量源', kind: 'text' },
            { key: 'value', label: '支付人数', kind: 'int' },
          ]} />
      </Group>

      {/* 服务健康 */}
      <Group title="服务健康">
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
