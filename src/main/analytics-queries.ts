// src/main/analytics-queries.ts
//
// 原生分析界面 MVP (蓝图 §6 看见+决策, 2026-06-02) 取数层.
//
// 全部走 pg-client 直查 omni_vibe_db (只读为主, markHandled/markExpected 写).
// schema 已就绪 (migration 034-037 expand schema 已 apply 到 live DB):
//   - v_metric_rollup(platform,category,sku_id,sku_name,date,metric_name,row_count,value_sum,value_avg)
//   - mvp_daily_metric(sku_id,date,metric_name,value,platform)
//   - mvp_anomaly(... severity,delta_pct,handled,expected,as_of,baseline_value,today_value,platform) JOIN mvp_sku 取 name
//   - mvp_expected_event(sku_id,metric_name,platform,rule_id,start_date,end_date,reason)
//   - mcp.improvement_proposals(mode='analysis' 是另一 agent 写的分析侧提议)
//
// fail-open 哲学: 查不到返空数组 / 空序列, 不抛 (handler 层再兜一层 try/catch).
//
// 2026-06-11 变更: kpiSnapshot 由"逐 metric 串行 metricScalar"改为批量 SQL (sum/avg
// 三窗各 1 条 + latest 三窗各 1 条 + as_of/benchmark 各 1 条, 26 KPI 100+ 次 → ~8 次),
// 输出契约 (AnalyticsKpiSnapshotResult/MetricKpi) 一字不改; resolveRange 导出给
// economics-queries.ts 复用.

import { getPgPool } from './pg-client'
import type {
  AnalyticsGlobalHealthResult, MetricSeries,
  AnalyticsAnomaliesResult, AnomalyCard,
  AnalyticsDrilldownResult, DrilldownPlatformNode, DrilldownCategoryNode, DrilldownSkuNode,
  AnalyticsProposalsResult, ProposalCard,
  AnalyticsMutateResult,
  AnalyticsRange, AnalyticsFilter,
  AnalyticsDimensionsResult,
  AnalyticsKpiSnapshotResult, MetricKpi,
  AnalyticsMetricSeriesResult, MetricTrend, TrendPoint,
  AnalyticsDrilldownDeepArg, AnalyticsDrilldownDeepResult, DrilldownNode,
  AnalyticsFunnelResult, FunnelStage,
  AnalyticsRankArg, AnalyticsRankResult, RankRow,
  AnalyticsFiveAResult, FiveALayer,
  AnalyticsAssetPerfResult, AssetPerfRow,
} from '@shared/types'

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined) return null
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : null
}
const iso = (v: unknown): string | null => {
  if (!v) return null
  if (v instanceof Date) return v.toISOString()
  return String(v)
}
// date 列返回的是 Date (pg 自动转), 但只要 YYYY-MM-DD; 折线 x 轴用这格式
const dateStr = (v: unknown): string => {
  if (v instanceof Date) {
    const y = v.getUTCFullYear()
    const m = String(v.getUTCMonth() + 1).padStart(2, '0')
    const d = String(v.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return String(v ?? '')
}

// 关键指标白名单: gmv_paid 必有, 有则带毛利/ROI/订单相关.
// 顺序即图例展示顺序; 实际只画 mvp_daily_metric 里真有数据的那几条.
const HEALTH_METRICS = [
  'gmv_paid', 'orders', 'buyers', 'customer_price',
  'marketing_gmv', 'ad_cost_ratio', 'refund_amount',
]

/**
 * 1) 全局健康趋势: 近 days 天, 关键指标按日聚合 (跨 sku sum) 的多条时间序列.
 *    每条序列带 as_of (该指标 max(date)) 给 freshness 标用.
 */
export async function globalHealth(
  days: number, platform: string,
): Promise<AnalyticsGlobalHealthResult> {
  const pool = getPgPool()
  // 单查: 近 days 天, 白名单指标, 按 (metric_name, date) sum value (跨 sku 汇总全局大盘)
  const r = await pool.query<{ metric_name: string; date: Date; value_sum: string }>(
    `SELECT metric_name, date, SUM(value) AS value_sum
       FROM mvp_daily_metric
      WHERE platform = $1
        AND sku_id = '_SHOP_'
        AND metric_name = ANY($2)
        AND date >= CURRENT_DATE - ($3::int - 1)
      GROUP BY metric_name, date
      ORDER BY metric_name, date`,
    [platform, HEALTH_METRICS, days],
  )
  // 每指标的 as_of = 该指标全局 max(date) (可能超出 days 窗口, 表明最新数据何时)
  const asOfRows = await pool.query<{ metric_name: string; as_of: Date }>(
    `SELECT metric_name, MAX(date) AS as_of
       FROM mvp_daily_metric
      WHERE platform = $1 AND sku_id = '_SHOP_' AND metric_name = ANY($2)
      GROUP BY metric_name`,
    [platform, HEALTH_METRICS],
  )
  const asOfMap = new Map<string, string | null>()
  for (const row of asOfRows.rows) asOfMap.set(row.metric_name, iso(row.as_of))

  const byMetric = new Map<string, MetricSeries>()
  for (const row of r.rows) {
    let s = byMetric.get(row.metric_name)
    if (!s) {
      s = { metric_name: row.metric_name, as_of: asOfMap.get(row.metric_name) ?? null, points: [] }
      byMetric.set(row.metric_name, s)
    }
    s.points.push({ date: dateStr(row.date), value: num(row.value_sum) })
  }
  // 按白名单顺序输出 (有数据的才进)
  const series: MetricSeries[] = HEALTH_METRICS
    .map((m) => byMetric.get(m))
    .filter((s): s is MetricSeries => !!s && s.points.length > 0)

  return { ok: true, platform, days, series }
}

/**
 * 2) 异动卡片: 未处理 + 未 expected, 按 severity (critical>warning>info) + detected_at DESC.
 *    JOIN mvp_sku 取 name. as_of 给"过期置灰"判断用 (as_of 超 24h).
 */
export async function anomalies(limit: number): Promise<AnalyticsAnomaliesResult> {
  const pool = getPgPool()
  const r = await pool.query(
    `SELECT a.id, a.sku_id, s.name AS sku_name, a.severity, a.metric_name,
            a.rule_id, a.description, a.delta_pct, a.detected_at, a.as_of,
            a.platform, a.baseline_value, a.today_value, a.expected
       FROM mvp_anomaly a
       LEFT JOIN mvp_sku s ON s.id = a.sku_id
      WHERE a.handled = false AND a.expected = false
      ORDER BY CASE a.severity
                 WHEN 'critical' THEN 0
                 WHEN 'warning'  THEN 1
                 WHEN 'info'     THEN 2
                 ELSE 3 END,
               a.detected_at DESC
      LIMIT $1`,
    [limit],
  )
  const list: AnomalyCard[] = r.rows.map((row) => ({
    id: Number(row.id),
    sku_id: row.sku_id,
    sku_name: row.sku_name ?? null,
    severity: row.severity ?? null,
    metric_name: row.metric_name ?? null,
    rule_id: row.rule_id ?? null,
    description: row.description ?? null,
    delta_pct: numOrNull(row.delta_pct),
    detected_at: iso(row.detected_at) || '',
    as_of: iso(row.as_of),
    platform: row.platform ?? null,
    baseline_value: numOrNull(row.baseline_value),
    today_value: numOrNull(row.today_value),
    expected: row.expected === true,
  }))
  return { ok: true, anomalies: list }
}

/**
 * 3) 平台→品类→sku 下钻: v_metric_rollup 近 days 天某指标的层级聚合.
 *    先抖音 (platform 参数默认 douyin). 返嵌套树 (一层一层展开).
 */
export async function drilldown(
  metricName: string, days: number, platform: string,
): Promise<AnalyticsDrilldownResult> {
  const pool = getPgPool()
  const r = await pool.query<{
    platform: string; category: string | null; sku_id: string; sku_name: string | null
    value_sum: string; row_count: string
  }>(
    `SELECT platform, category, sku_id, sku_name,
            SUM(value_sum) AS value_sum, SUM(row_count) AS row_count
       FROM v_metric_rollup
      WHERE platform = $1
        AND metric_name = $2
        AND date >= CURRENT_DATE - ($3::int - 1)
      GROUP BY platform, category, sku_id, sku_name
      ORDER BY SUM(value_sum) DESC`,
    [platform, metricName, days],
  )
  const asOfRow = await pool.query<{ as_of: Date }>(
    `SELECT MAX(date) AS as_of FROM v_metric_rollup WHERE platform = $1 AND metric_name = $2`,
    [platform, metricName],
  )
  const asOf = iso(asOfRow.rows[0]?.as_of)

  // 聚成 platform → category → sku 树
  const platMap = new Map<string, DrilldownPlatformNode>()
  for (const row of r.rows) {
    const p = row.platform
    let pNode = platMap.get(p)
    if (!pNode) {
      pNode = { platform: p, value_sum: 0, row_count: 0, categories: [] }
      platMap.set(p, pNode)
    }
    const catName = row.category || '未分类'
    let cNode = pNode.categories.find((c) => c.category === catName)
    if (!cNode) {
      cNode = { category: catName, value_sum: 0, row_count: 0, skus: [] }
      pNode.categories.push(cNode)
    }
    const sku: DrilldownSkuNode = {
      sku_id: row.sku_id,
      sku_name: row.sku_name ?? null,
      value_sum: num(row.value_sum),
      row_count: num(row.row_count),
    }
    cNode.skus.push(sku)
    cNode.value_sum += sku.value_sum
    cNode.row_count += sku.row_count
    pNode.value_sum += sku.value_sum
    pNode.row_count += sku.row_count
  }
  // category 内 sku 已按 value_sum DESC (查询级), category 也按 value_sum DESC 排
  const platforms = Array.from(platMap.values())
  for (const p of platforms) p.categories.sort((a, b) => b.value_sum - a.value_sum)
  platforms.sort((a, b) => b.value_sum - a.value_sum)

  return { ok: true, metric_name: metricName, days, as_of: asOf, platforms }
}

/**
 * 4) 诊断官改进建议 (分析侧): mcp.improvement_proposals where mode='analysis' and status='open',
 *    按 priority DESC. mode='analysis' 是另一 agent 在写; 没数据 → 空数组 (空态).
 */
export async function proposals(limit: number): Promise<AnalyticsProposalsResult> {
  const pool = getPgPool()
  const r = await pool.query(
    `SELECT id, mode, source, title, observation, hypothesis, priority, priority_reason,
            confidence, sample_size, occurrences, status, first_seen_at, last_seen_at
       FROM mcp.improvement_proposals
      WHERE mode = 'analysis' AND status = 'open'
      ORDER BY priority DESC, last_seen_at DESC
      LIMIT $1`,
    [limit],
  )
  const list: ProposalCard[] = r.rows.map((row) => ({
    id: String(row.id),
    mode: row.mode,
    source: row.source,
    title: row.title,
    observation: row.observation,
    hypothesis: row.hypothesis ?? null,
    priority: num(row.priority),
    priority_reason: row.priority_reason ?? null,
    confidence: row.confidence,
    sample_size: Number(row.sample_size) || 0,
    occurrences: Number(row.occurrences) || 0,
    status: row.status,
    first_seen_at: iso(row.first_seen_at) || '',
    last_seen_at: iso(row.last_seen_at) || '',
  }))
  return { ok: true, proposals: list }
}

/**
 * 5a) 异动"已处理": UPDATE mvp_anomaly SET handled=true, handled_at=now().
 */
export async function markHandled(id: number): Promise<AnalyticsMutateResult> {
  const pool = getPgPool()
  const r = await pool.query(
    `UPDATE mvp_anomaly SET handled = true, handled_at = NOW() WHERE id = $1`,
    [id],
  )
  if (r.rowCount === 0) return { ok: false, error: 'not_found' }
  return { ok: true }
}

/**
 * 5b) 异动"这是预期": UPDATE mvp_anomaly SET expected=true + INSERT mvp_expected_event
 *     (取该异常的 sku_id/metric_name/platform/rule_id, start=今天, end=今天+days).
 *     单事务: 标 expected 的同时登记预期窗口, 让之后同 sku/metric 不再误报异动.
 */
export async function markExpected(
  id: number, reason: string | undefined, days: number,
): Promise<AnalyticsMutateResult> {
  const pool = getPgPool()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const upd = await client.query<{
      sku_id: string; metric_name: string | null; platform: string | null; rule_id: string | null
    }>(
      `UPDATE mvp_anomaly SET expected = true
        WHERE id = $1
        RETURNING sku_id, metric_name, platform, rule_id`,
      [id],
    )
    if (upd.rowCount === 0) {
      await client.query('ROLLBACK')
      return { ok: false, error: 'not_found' }
    }
    const row = upd.rows[0]
    await client.query(
      `INSERT INTO mvp_expected_event
         (sku_id, metric_name, platform, rule_id, start_date, end_date, reason)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, CURRENT_DATE + ($5::int), $6)`,
      [
        row.sku_id, row.metric_name, row.platform || 'douyin', row.rule_id,
        Math.max(0, days), reason || null,
      ],
    )
    await client.query('COMMIT')
    return { ok: true }
  } catch (e) {
    try { await client.query('ROLLBACK') } catch { /* swallow */ }
    return { ok: false, error: (e as Error).message }
  } finally {
    client.release()
  }
}

// ============================================================================
// 桌面分析面 2.0 — 强可视化 BI 取数 (蓝图 §6, 2026-06-03)
// ============================================================================
//
// 共享契约: 落库表 mvp_daily_metric(sku_id,date,metric_name,value,platform);
// 全店行 sku_id='_SHOP_'; platform='douyin'. 同行 mvp_industry_benchmark.
// 口径: 金额已 ÷100 入库 (这里不再换算); rate/sov/占比存 0-1; rank 越小越好.
//
// 全部 fail-open: 查不到返 0/空, 不抛 (handler 再兜一层 try/catch).

const SHOP_SENTINEL = '_SHOP_'

// --- metric 元数据: 中文名 / 单位 / 聚合方式 / 越小越好 ---
// 没列到的 metric 用 fallback (metric_name 本身 + sum + '').
interface MetricMeta {
  label: string
  unit: string
  agg: 'sum' | 'latest' | 'avg'
  lower_is_better?: boolean
}
const METRIC_META: Record<string, MetricMeta> = {
  // 金额/计数类 → sum
  gmv_paid: { label: '支付金额', unit: '元', agg: 'sum' },
  gmv: { label: '成交金额', unit: '元', agg: 'sum' },
  // ↓ 罗盘 flow_source_funnel 抓的是「近7天窗口」快照值, 不是日增量 — 跨日 SUM 会重复计窗 (2026-06-11 审计)
  buyer_count: { label: '支付买家(近7天)', unit: '人', agg: 'latest' },
  buyers: { label: '买家数', unit: '人', agg: 'sum' },
  orders: { label: '订单数', unit: '单', agg: 'sum' },
  product_click_uv: { label: '商品点击(近7天)', unit: '人', agg: 'latest' },
  product_show_uv: { label: '商品曝光(近7天)', unit: '人', agg: 'latest' },
  marketing_gmv: { label: '营销 GMV', unit: '元', agg: 'sum' },
  marketing_orders: { label: '营销订单', unit: '单', agg: 'sum' },
  marketing_buyers: { label: '营销买家', unit: '人', agg: 'sum' },
  marketing_exposure: { label: '营销曝光', unit: '次', agg: 'sum' },
  refund_amount: { label: '退款金额', unit: '元', agg: 'sum', lower_is_better: true },
  refund_orders: { label: '退款订单', unit: '单', agg: 'sum', lower_is_better: true },
  gmv_paid_card_7d: { label: '7日支付金额(看板)', unit: '元', agg: 'latest' },
  uv_card_show_7d: { label: '7日曝光人数(看板)', unit: '人', agg: 'latest' },
  // 比率类 → latest/avg, 单位 %
  pay_conversion: { label: '支付转化率(近7天)', unit: '%', agg: 'latest' },
  pay_conversion_card_7d: { label: '7日支付转化率', unit: '%', agg: 'latest' },
  ad_cost_ratio: { label: '广告成本占比', unit: '%', agg: 'latest', lower_is_better: true },
  refund_rate: { label: '退款率(旧·停更)', unit: '%', agg: 'latest', lower_is_better: true },
  refund_amt: { label: '退款金额', unit: '元', agg: 'sum', lower_is_better: true },
  refund_order_cnt: { label: '退款单数', unit: '单', agg: 'sum', lower_is_better: true },
  search_sov: { label: '搜索声量份额', unit: '%', agg: 'latest' },
  asset_5a_a3_inflow_rate: { label: 'A3 流入率', unit: '%', agg: 'latest' },
  asset_5a_a3_cover: { label: 'A3 覆盖人数', unit: '人', agg: 'latest' },
  customer_price: { label: '客单价(旧·停更)', unit: '元', agg: 'latest' },
  per_customer_price: { label: '客单价', unit: '元', agg: 'latest' },
  // 评分类 → latest, 单位 分
  experience_score: { label: '体验分', unit: '分', agg: 'latest' },
  experience_product: { label: '商品体验分', unit: '分', agg: 'latest' },
  experience_goods_score: { label: '商品体验分', unit: '分', agg: 'latest' },
  experience_logistics: { label: '物流体验分', unit: '分', agg: 'latest' },
  experience_logistics_score: { label: '物流体验分', unit: '分', agg: 'latest' },
  experience_service: { label: '服务体验分', unit: '分', agg: 'latest' },
  experience_service_score: { label: '服务体验分', unit: '分', agg: 'latest' },
  // 5A 资产 → latest (存量快照)
  asset_5a_total: { label: '5A 总资产', unit: '人', agg: 'latest' },
  asset_5a_a1: { label: 'A1 认知', unit: '人', agg: 'latest' },
  asset_5a_a2: { label: 'A2 吸引', unit: '人', agg: 'latest' },
  asset_5a_a3: { label: 'A3 问询', unit: '人', agg: 'latest' },
  asset_5a_a4: { label: 'A4 行动', unit: '人', agg: 'latest' },
  asset_5a_a5: { label: 'A5 拥护', unit: '人', agg: 'latest' },
  asset_5a_day_added: { label: '5A 日增', unit: '人', agg: 'sum' },
  asset_5a_day_loss: { label: '5A 日流失', unit: '人', agg: 'sum', lower_is_better: true },
  // 排名类 → latest, 越小越好
  industry_rank: { label: '行业排名', unit: '名', agg: 'latest', lower_is_better: true },
  industry_rank_5a: { label: '5A 行业排名', unit: '名', agg: 'latest', lower_is_better: true },
  industry_rank_diff: { label: '行业排名变化', unit: '名Δ', agg: 'latest' },
  search_brand_rank: { label: '搜索品牌排名', unit: '名', agg: 'latest', lower_is_better: true },
  gmv_share_best_selling: { label: '爆款 GMV 占比', unit: '%', agg: 'latest' },
  gmv_share_normal: { label: '常规款 GMV 占比', unit: '%', agg: 'latest' },
  // ── BI 2.0 第1/3批 诊断标量补全 (落库已有, 之前无 META → 现做成 KPI 卡可见) ──
  // 行业排名 (越小越好; 涨跌/变化是 delta 走中性着色)
  industry_pay_rank: { label: '行业支付排名', unit: '名', agg: 'latest', lower_is_better: true },
  industry_pay_rank_change: { label: '支付排名变化', unit: '名Δ', agg: 'latest' },
  industry_card_pay_rank: { label: '商品卡支付排名', unit: '名', agg: 'latest', lower_is_better: true },
  industry_live_pay_rank: { label: '直播支付排名', unit: '名', agg: 'latest', lower_is_better: true },
  industry_video_pay_rank: { label: '视频支付排名', unit: '名', agg: 'latest', lower_is_better: true },
  // 服务健康 (好评率 / 同行好评率 / 差评数)
  positive_comment_rate: { label: '好评率', unit: '%', agg: 'latest' },
  positive_comment_rate_peers: { label: '同行好评率', unit: '%', agg: 'latest' },
  negative_count: { label: '差评数', unit: '条', agg: 'latest', lower_is_better: true },
  // 投放 / 转化诊断 (snapshot 走 latest, 避免跨日错误求和)
  ad_costed_amt: { label: '广告消耗', unit: '元', agg: 'sum' },
  show_click_rate: { label: '曝光点击率', unit: '%', agg: 'latest' },
  click_pay_rate: { label: '点击支付率', unit: '%', agg: 'latest' },
  income_amt: { label: '商品收入', unit: '元', agg: 'sum' },
  // 新老客
  new_usr_pay_amt: { label: '新客支付额', unit: '元', agg: 'latest' },
  new_usr_pay_amt_ratio: { label: '新客支付占比', unit: '%', agg: 'latest' },
  old_usr_pay_amt: { label: '老客支付额', unit: '元', agg: 'latest' },
  // 货品头部 / 价格带
  top_sku_gmv_paid: { label: '头部 SKU 支付额', unit: '元', agg: 'latest' },
  top_sku_gmv_net: { label: '头部 SKU 结算额', unit: '元', agg: 'latest' },
  category_top_band_gmv_ratio: { label: '主力价格带 GMV 占比', unit: '%', agg: 'latest' },
  // 搜索诊断
  search_core_pay_amt: { label: '搜索核心支付额', unit: '元', agg: 'latest' },
  search_click_ratio: { label: '搜索点击率', unit: '%', agg: 'latest' },
  // 品牌资产 (NSR / 声量 / 心智)
  brand_nsr: { label: '品牌 NSR 净推荐', unit: '%', agg: 'latest' },
  brand_positive_rate: { label: '品牌好评声量', unit: '%', agg: 'latest' },
  brand_negative_rate: { label: '品牌差评声量', unit: '%', agg: 'latest', lower_is_better: true },
  brand_mind_association: { label: '品牌心智联想', unit: '人', agg: 'latest' },
  brand_mind_industry_rank: { label: '心智行业排名', unit: '名', agg: 'latest', lower_is_better: true },
  brand_preference: { label: '品牌偏好度', unit: '%', agg: 'latest' },
  // 待办 (越少越好)
  todo_unsend_cnt: { label: '待发货', unit: '单', agg: 'latest', lower_is_better: true },
  todo_aftersale_cnt: { label: '待售后', unit: '单', agg: 'latest', lower_is_better: true },
}
function metaOf(metric: string): MetricMeta {
  return METRIC_META[metric] || { label: metric, unit: '', agg: 'sum' }
}
// 单位 % 的指标 (存 0-1) 在展示前 ×100; 这里取数层只返原始值, UI 按 unit 自行格式化.

// --- 时间窗解析: preset → [start, end] (含两端, YYYY-MM-DD) ---
// 本地时区取日 (中国运营日): UTC 取法在北京 0-8 点会把「今天」算成昨天;
// 窗口锚点 'T00:00:00Z' 解析的 Date 在 UTC+8 下本地取日仍是同一天, 数学不受影响.
function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}
export function resolveRange(range: AnalyticsRange): { start: string; end: string; days: number } {
  const today = new Date()
  const todayStr = ymd(today)
  if (range.preset === 'custom' && range.start && range.end) {
    const s = new Date(range.start + 'T00:00:00Z')
    const e = new Date(range.end + 'T00:00:00Z')
    const days = Math.max(1, Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1)
    return { start: range.start, end: range.end, days }
  }
  if (range.preset === 'today') {
    return { start: todayStr, end: todayStr, days: 1 }
  }
  if (range.preset === 'this_month') {
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
    const days = Math.round((today.getTime() - first.getTime()) / 86_400_000) + 1
    return { start: ymd(first), end: todayStr, days }
  }
  const n = range.preset === '30d' ? 30 : 7
  const start = new Date(today.getTime() - (n - 1) * 86_400_000)
  return { start: ymd(start), end: todayStr, days: n }
}
// 上一个等长窗口 (环比基准)
function prevWindow(start: string, days: number): { start: string; end: string } {
  const s = new Date(start + 'T00:00:00Z')
  const prevEnd = new Date(s.getTime() - 86_400_000)
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86_400_000)
  return { start: ymd(prevStart), end: ymd(prevEnd) }
}
// 去年同期窗口 (同比基准)
function yoyWindow(start: string, end: string): { start: string; end: string } {
  const shift = (d: string) => {
    const dt = new Date(d + 'T00:00:00Z')
    dt.setUTCFullYear(dt.getUTCFullYear() - 1)
    return ymd(dt)
  }
  return { start: shift(start), end: shift(end) }
}

// SQL 聚合表达式 (按 agg 模式选): sum / latest(最后一天) / avg
function aggSql(agg: 'sum' | 'latest' | 'avg'): string {
  if (agg === 'sum') return 'COALESCE(SUM(value), 0)'
  if (agg === 'avg') return 'COALESCE(AVG(value), 0)'
  // latest: 取窗口内 max(date) 那行 value (用 DISTINCT ON 在外层做; 这里返 avg 兜底用不到)
  return 'COALESCE(AVG(value), 0)'
}

// 给单 metric 在 [start,end] 窗口内的聚合标量 (按 agg 模式). filter 决定 sku 维度.
async function metricScalar(
  metric: string, start: string, end: string, platform: string,
  filter: AnalyticsFilter | undefined, agg: 'sum' | 'latest' | 'avg',
): Promise<number | null> {
  const pool = getPgPool()
  const skuId = filter?.sku_id
  // category 过滤需 join mvp_sku (sku_id != _SHOP_ 才有 category)
  const cat = filter?.category
  if (agg === 'latest') {
    // 取窗口内最后一天的值 (跨 sku 时 sum 当天所有 sku, 单 sku 时就那一行)
    const r = await pool.query<{ v: string }>(
      `WITH last_day AS (
         SELECT MAX(date) AS d FROM mvp_daily_metric
          WHERE metric_name = $1 AND platform = $2
            AND date BETWEEN $3 AND $4
            ${skuId ? 'AND sku_id = $5' : ''}
       )
       SELECT COALESCE(SUM(m.value), 0) AS v
         FROM mvp_daily_metric m
         ${cat && !skuId ? 'JOIN mvp_sku s ON s.id = m.sku_id' : ''}
        WHERE m.metric_name = $1 AND m.platform = $2
          AND m.date = (SELECT d FROM last_day)
          ${skuId ? 'AND m.sku_id = $5' : ''}
          ${cat && !skuId ? 'AND s.category = $5' : ''}`,
      skuId ? [metric, platform, start, end, skuId] : (cat ? [metric, platform, start, end, cat] : [metric, platform, start, end]),
    )
    const v = r.rows[0]?.v
    return v == null ? null : num(v)
  }
  // sum / avg
  let sql = `SELECT ${aggSql(agg)} AS v
               FROM mvp_daily_metric m
               ${cat && !skuId ? 'JOIN mvp_sku s ON s.id = m.sku_id' : ''}
              WHERE m.metric_name = $1 AND m.platform = $2
                AND m.date BETWEEN $3 AND $4`
  const params: unknown[] = [metric, platform, start, end]
  if (skuId) { sql += ` AND m.sku_id = $${params.length + 1}`; params.push(skuId) }
  if (cat && !skuId) { sql += ` AND s.category = $${params.length + 1}`; params.push(cat) }
  const r = await pool.query<{ v: string }>(sql, params)
  const v = r.rows[0]?.v
  return v == null ? null : num(v)
}

/**
 * D1) 维度选项: 筛选器下拉用. platform / category / sku 实际可选值.
 */
export async function dimensions(): Promise<AnalyticsDimensionsResult> {
  const pool = getPgPool()
  const [plat, cats, skus] = await Promise.all([
    pool.query<{ platform: string }>(
      `SELECT DISTINCT platform FROM mvp_daily_metric WHERE platform IS NOT NULL ORDER BY platform`,
    ),
    pool.query<{ category: string }>(
      `SELECT DISTINCT category FROM mvp_sku WHERE category IS NOT NULL AND category <> '' ORDER BY category`,
    ),
    pool.query<{ sku_id: string; name: string | null }>(
      `SELECT id AS sku_id, name FROM mvp_sku
        WHERE status = 'active' AND id <> $1
        ORDER BY in_focus_pool DESC NULLS LAST, name
        LIMIT 200`,
      [SHOP_SENTINEL],
    ),
  ])
  return {
    ok: true,
    platforms: plat.rows.map((r) => r.platform),
    categories: cats.rows.map((r) => r.category),
    skus: skus.rows.map((r) => ({ sku_id: r.sku_id, name: r.name })),
  }
}

// 读某 metric 在某日期的同行标杆 (mvp_industry_benchmark; category_id 缺省 _ALL_/空兜底)
async function benchmarkOf(
  metric: string, onOrBefore: string,
): Promise<{ avg: number | null; top: number | null; pct: number | null; rank: number | null }> {
  const pool = getPgPool()
  const r = await pool.query<{
    industry_avg: string | null; industry_top: string | null
    percentile: string | null; industry_rank: number | null
  }>(
    `SELECT industry_avg, industry_top, percentile, industry_rank
       FROM mvp_industry_benchmark
      WHERE metric_name = $1 AND date <= $2
      ORDER BY date DESC
      LIMIT 1`,
    [metric, onOrBefore],
  )
  const row = r.rows[0]
  if (!row) return { avg: null, top: null, pct: null, rank: null }
  return {
    avg: numOrNull(row.industry_avg),
    top: numOrNull(row.industry_top),
    pct: numOrNull(row.percentile),
    rank: row.industry_rank ?? null,
  }
}

/**
 * D2) 单值卡 (KPI snapshot): 每个 metric 当前窗口值 + 环比 + 同比 + 同行分位.
 *     全店口径默认 sku_id='_SHOP_'; filter.sku_id 时单 SKU; category 时品类汇总.
 *
 *     批量化 (2026-06-11): 原版逐 metric 串行 metricScalar (26 KPI ≈ 100+ 次 SQL),
 *     改为 sum/avg 型三窗各 1 条 (metric_name = ANY + GROUP BY)、latest 型三窗各
 *     1 条 (JOIN 各 metric 窗口末日再 SUM 当日)、as_of 1 条、benchmark 1 条
 *     (DISTINCT ON 取各 metric 截至 end 最新行). 输出契约与原版完全一致:
 *     - METRIC_META 驱动 agg 选择 / _SHOP_ 强制 / benchmark 仅全店口径
 *     - latest 末日子查询只带 sku 过滤不带 category (原 metricScalar 同口径)
 *     - 无数据 metric 值为 0 (镜像原版 COALESCE(...,0) 行为), 不返 null
 */
export async function kpiSnapshot(
  metrics: string[], range: AnalyticsRange, filter: AnalyticsFilter | undefined,
): Promise<AnalyticsKpiSnapshotResult> {
  const pool = getPgPool()
  const platform = filter?.platform || 'douyin'
  const { start, end, days } = resolveRange(range)
  const prev = prevWindow(start, days)
  const yoy = yoyWindow(start, end)
  // 全店口径: filter 没指定 sku/category 时, 默认查 _SHOP_ 哨兵行
  const effFilter: AnalyticsFilter = { ...filter, platform }
  if (!effFilter.sku_id && !effFilter.category) effFilter.sku_id = SHOP_SENTINEL
  const skuId = effFilter.sku_id
  const cat = effFilter.category

  if (metrics.length === 0) return { ok: true, kpis: [] }

  const sumAvgMetrics = metrics.filter((m) => metaOf(m).agg !== 'latest')
  const latestMetrics = metrics.filter((m) => metaOf(m).agg === 'latest')

  // sum/avg 型一窗一条: SUM + AVG 同查, 各 metric 各取所需
  const sumAvgWindow = async (s: string, e: string): Promise<Map<string, { s: number; a: number; cd: number }>> => {
    const map = new Map<string, { s: number; a: number; cd: number }>()
    if (sumAvgMetrics.length === 0) return map
    const join = cat && !skuId ? 'JOIN mvp_sku sk ON sk.id = m.sku_id' : ''
    let sql = `SELECT m.metric_name, COALESCE(SUM(m.value), 0) AS s, COALESCE(AVG(m.value), 0) AS a,
                      COUNT(DISTINCT m.date)::int AS cd
                 FROM mvp_daily_metric m
                 ${join}
                WHERE m.metric_name = ANY($1) AND m.platform = $2
                  AND m.date BETWEEN $3 AND $4`
    const params: unknown[] = [sumAvgMetrics, platform, s, e]
    if (skuId) { sql += ` AND m.sku_id = $${params.length + 1}`; params.push(skuId) }
    else if (cat) { sql += ` AND sk.category = $${params.length + 1}`; params.push(cat) }
    sql += ' GROUP BY m.metric_name'
    const r = await pool.query<{ metric_name: string; s: string; a: string; cd: number }>(sql, params)
    for (const row of r.rows) map.set(row.metric_name, { s: num(row.s), a: num(row.a), cd: Number(row.cd) || 0 })
    return map
  }

  // latest 型一窗一条: 子查询取各 metric 窗口末日 (只带 sku 过滤, 不带 category —— 原
  // metricScalar 同口径), 外层 SUM 当日值 (跨 sku 时求和, 单 sku 就那一行)
  const latestWindow = async (s: string, e: string): Promise<Map<string, number>> => {
    const map = new Map<string, number>()
    if (latestMetrics.length === 0) return map
    const join = cat && !skuId ? 'JOIN mvp_sku sk ON sk.id = m.sku_id' : ''
    const params: unknown[] = [latestMetrics, platform, s, e]
    const skuRef = skuId ? `$${params.length + 1}` : ''
    let sql = `SELECT m.metric_name, COALESCE(SUM(m.value), 0) AS v
                 FROM mvp_daily_metric m
                 JOIN (SELECT metric_name, MAX(date) AS d
                         FROM mvp_daily_metric
                        WHERE metric_name = ANY($1) AND platform = $2
                          AND date BETWEEN $3 AND $4
                          ${skuId ? `AND sku_id = ${skuRef}` : ''}
                        GROUP BY metric_name) ld
                   ON ld.metric_name = m.metric_name AND ld.d = m.date
                 ${join}
                WHERE m.platform = $2`
    if (skuId) { sql += ` AND m.sku_id = ${skuRef}`; params.push(skuId) }
    else if (cat) { sql += ` AND sk.category = $${params.length + 1}`; params.push(cat) }
    sql += ' GROUP BY m.metric_name'
    const r = await pool.query<{ metric_name: string; v: string }>(sql, params)
    for (const row of r.rows) map.set(row.metric_name, num(row.v))
    return map
  }

  // as_of 合一条: 各 metric 全局最新日
  const asOfAll = async (): Promise<Map<string, string | null>> => {
    const r = await pool.query<{ metric_name: string; as_of: Date }>(
      `SELECT metric_name, MAX(date) AS as_of FROM mvp_daily_metric
        WHERE metric_name = ANY($1) AND platform = $2
        GROUP BY metric_name`,
      [metrics, platform],
    )
    const map = new Map<string, string | null>()
    for (const row of r.rows) map.set(row.metric_name, iso(row.as_of))
    return map
  }

  // benchmark 合两条 (仅全店口径取):
  //   latest 型 → 截至 end 最新一行 (快照对快照, 同口径可比);
  //   sum 型   → 窗口内日均 AVG(industry_avg) (benchmark 是逐日行, 拿单日值配窗口
  //              累计会得出"自家是同行 12 倍"的反向结论 — 2026-06-11 审计) , 窗口无行回退最新一行.
  const bmAll = async (): Promise<Map<string, { avg: number | null; top: number | null; pct: number | null; rank: number | null }>> => {
    const map = new Map<string, { avg: number | null; top: number | null; pct: number | null; rank: number | null }>()
    if (skuId !== SHOP_SENTINEL) return map
    const r = await pool.query<{
      metric_name: string; industry_avg: string | null; industry_top: string | null
      percentile: string | null; industry_rank: number | null
    }>(
      `SELECT DISTINCT ON (metric_name)
              metric_name, industry_avg, industry_top, percentile, industry_rank
         FROM mvp_industry_benchmark
        WHERE metric_name = ANY($1) AND date <= $2
        ORDER BY metric_name, date DESC`,
      [metrics, end],
    )
    for (const row of r.rows) {
      map.set(row.metric_name, {
        avg: numOrNull(row.industry_avg),
        top: numOrNull(row.industry_top),
        pct: numOrNull(row.percentile),
        rank: row.industry_rank ?? null,
      })
    }
    if (sumAvgMetrics.length > 0) {
      const w = await pool.query<{ metric_name: string; avg_w: string | null; top_w: string | null }>(
        `SELECT metric_name, AVG(industry_avg) AS avg_w, AVG(industry_top) AS top_w
           FROM mvp_industry_benchmark
          WHERE metric_name = ANY($1) AND date BETWEEN $2 AND $3
          GROUP BY metric_name`,
        [sumAvgMetrics, start, end],
      )
      for (const row of w.rows) {
        const prevRow = map.get(row.metric_name)
        map.set(row.metric_name, {
          avg: numOrNull(row.avg_w),
          top: numOrNull(row.top_w),
          pct: prevRow?.pct ?? null,
          rank: prevRow?.rank ?? null,
        })
      }
    }
    return map
  }

  const [curSA, prevSA, yoySA, curL, prevL, yoyL, asOfMap, bmMap] = await Promise.all([
    sumAvgWindow(start, end),
    sumAvgWindow(prev.start, prev.end),
    sumAvgWindow(yoy.start, yoy.end),
    latestWindow(start, end),
    latestWindow(prev.start, prev.end),
    latestWindow(yoy.start, yoy.end),
    asOfAll(),
    bmAll(),
  ])

  const pct = (a: number | null, b: number | null): number | null => {
    if (a == null || b == null || b === 0) return null
    return (a - b) / Math.abs(b)
  }
  // 窗口内完全无行 → null (UI 显 '—'), 不再补 0: 补 0 会在数据断档窗口显示
  // "转化率 0.0% 环比 -100%" 的假崩盘 (2026-06-11 审计)
  const pick = (metric: string, agg: 'sum' | 'latest' | 'avg', sa: Map<string, { s: number; a: number; cd: number }>, l: Map<string, number>): number | null => {
    if (agg === 'latest') return l.has(metric) ? l.get(metric)! : null
    const row = sa.get(metric)
    if (!row) return null
    return agg === 'sum' ? row.s : row.a
  }

  const kpis: MetricKpi[] = metrics.map((metric) => {
    const meta = metaOf(metric)
    const value = pick(metric, meta.agg, curSA, curL)
    const prevValue = pick(metric, meta.agg, prevSA, prevL)
    const yoyValue = pick(metric, meta.agg, yoySA, yoyL)
    const bm = bmMap.get(metric) || { avg: null, top: null, pct: null, rank: null }
    const coveredDays = meta.agg !== 'latest' ? (curSA.get(metric)?.cd ?? null) : null
    return {
      metric_name: metric,
      label: meta.label,
      value,
      unit: meta.unit,
      agg: meta.agg,
      as_of: asOfMap.get(metric) ?? null,
      prev_value: prevValue,
      mom_pct: pct(value, prevValue),
      yoy_value: yoyValue,
      yoy_pct: pct(value, yoyValue),
      industry_avg: bm.avg,
      industry_top: bm.top,
      percentile: bm.pct,
      industry_rank: bm.rank,
      covered_days: coveredDays,
      lower_is_better: !!meta.lower_is_better,
    }
  })
  return { ok: true, kpis }
}

/**
 * D3) 趋势线: 每个 metric 在窗口内日序列, 可叠加环比 (上窗口对齐) + 同比 (去年对齐)
 *     + 同行基准线 (mvp_industry_benchmark 当日 avg/top).
 */
export async function metricSeries(
  metrics: string[], range: AnalyticsRange, filter: AnalyticsFilter | undefined,
  withCompare: boolean, withBenchmark: boolean,
): Promise<AnalyticsMetricSeriesResult> {
  const pool = getPgPool()
  const platform = filter?.platform || 'douyin'
  const { start, end, days } = resolveRange(range)
  const prev = prevWindow(start, days)
  const yoy = yoyWindow(start, end)
  const effFilter: AnalyticsFilter = { ...filter, platform }
  if (!effFilter.sku_id && !effFilter.category) effFilter.sku_id = SHOP_SENTINEL
  const skuId = effFilter.sku_id
  const cat = effFilter.category

  // 按 metric 分别拉日序列 (用 dailyMapForMetric 保证不同 metric 不混)
  const trends: MetricTrend[] = []
  for (const metric of metrics) {
    const meta = metaOf(metric)
    const cur = await dailyMapForMetric(metric, start, end, platform, skuId, cat)
    const prevMap = withCompare ? await dailyMapForMetric(metric, prev.start, prev.end, platform, skuId, cat) : null
    const yoyMap = withCompare ? await dailyMapForMetric(metric, yoy.start, yoy.end, platform, skuId, cat) : null
    const bmMap = withBenchmark ? await benchmarkDailyMap(metric, start, end) : null

    // 窗口内每一天 (补齐缺日为 null), x 轴用当前窗口日期
    const dates = enumerateDates(start, end)
    const prevDates = enumerateDates(prev.start, prev.end)
    const yoyDates = enumerateDates(yoy.start, yoy.end)
    const points: TrendPoint[] = dates.map((d, i) => ({
      date: d,
      value: cur.has(d) ? cur.get(d)! : null,
      prev: prevMap ? (prevMap.has(prevDates[i]) ? prevMap.get(prevDates[i])! : null) : undefined,
      yoy: yoyMap ? (yoyMap.has(yoyDates[i]) ? yoyMap.get(yoyDates[i])! : null) : undefined,
      industry_avg: bmMap ? (bmMap.avg.get(d) ?? null) : undefined,
      industry_top: bmMap ? (bmMap.top.get(d) ?? null) : undefined,
    }))
    const asOfRow = await pool.query<{ as_of: Date }>(
      `SELECT MAX(date) AS as_of FROM mvp_daily_metric WHERE metric_name = $1 AND platform = $2`,
      [metric, platform],
    )
    trends.push({
      metric_name: metric, label: meta.label, unit: meta.unit,
      as_of: iso(asOfRow.rows[0]?.as_of), points,
    })
  }
  return { ok: true, trends }
}

// 单 metric 日序列 (sum value), 返 Map<YYYY-MM-DD, number>
async function dailyMapForMetric(
  metric: string, start: string, end: string, platform: string,
  skuId: string | undefined, cat: string | undefined,
): Promise<Map<string, number>> {
  const pool = getPgPool()
  let sql = `SELECT m.date::text AS d, SUM(m.value) AS v
               FROM mvp_daily_metric m
               ${cat && !skuId ? 'JOIN mvp_sku s ON s.id = m.sku_id' : ''}
              WHERE m.metric_name = $1 AND m.platform = $2
                AND m.date BETWEEN $3 AND $4`
  const params: unknown[] = [metric, platform, start, end]
  if (skuId) { sql += ` AND m.sku_id = $${params.length + 1}`; params.push(skuId) }
  if (cat && !skuId) { sql += ` AND s.category = $${params.length + 1}`; params.push(cat) }
  sql += ' GROUP BY m.date ORDER BY m.date'
  const r = await pool.query<{ d: string; v: string }>(sql, params)
  const map = new Map<string, number>()
  for (const row of r.rows) map.set(row.d.slice(0, 10), num(row.v))
  return map
}

// 同行标杆日序列
async function benchmarkDailyMap(
  metric: string, start: string, end: string,
): Promise<{ avg: Map<string, number>; top: Map<string, number> }> {
  const pool = getPgPool()
  const r = await pool.query<{ d: string; a: string | null; t: string | null }>(
    `SELECT date::text AS d, industry_avg AS a, industry_top AS t
       FROM mvp_industry_benchmark
      WHERE metric_name = $1 AND date BETWEEN $2 AND $3`,
    [metric, start, end],
  )
  const avg = new Map<string, number>()
  const top = new Map<string, number>()
  for (const row of r.rows) {
    const d = row.d.slice(0, 10)
    if (row.a != null) avg.set(d, num(row.a))
    if (row.t != null) top.set(d, num(row.t))
  }
  return { avg, top }
}

// 枚举 [start,end] 每一天 (含两端)
function enumerateDates(start: string, end: string): string[] {
  const out: string[] = []
  let cur = new Date(start + 'T00:00:00Z')
  const e = new Date(end + 'T00:00:00Z')
  let guard = 0
  while (cur.getTime() <= e.getTime() && guard < 400) {
    out.push(ymd(cur))
    cur = new Date(cur.getTime() + 86_400_000)
    guard++
  }
  return out
}

/**
 * D4) 深度下钻: 一层一层 (platform → category → sku). level 决定返哪层节点,
 *     parent 过滤上一层取值. sku 是叶子 (has_children=false).
 */
export async function drilldownDeep(arg: AnalyticsDrilldownDeepArg): Promise<AnalyticsDrilldownDeepResult> {
  const pool = getPgPool()
  const platform = arg.filter?.platform || 'douyin'
  const { start, end } = resolveRange(arg.range)
  const metric = arg.metric_name
  // 用 mvp_daily_metric JOIN mvp_sku 拿 category/name (排除 _SHOP_ 哨兵, 它没 category)
  let groupExpr: string
  let labelExpr: string
  if (arg.level === 'platform') { groupExpr = 'm.platform'; labelExpr = 'm.platform' }
  else if (arg.level === 'category') { groupExpr = "COALESCE(NULLIF(s.category, ''), '未分类')"; labelExpr = groupExpr }
  else { groupExpr = 'm.sku_id'; labelExpr = 's.name' }

  // per-SKU 行是近7天滚动窗口快照 → 内层先每 SKU 取窗口末日值, 外层再按层聚合
  // (直接跨日 SUM 会重复计窗, 2026-06-11 审计)
  let sql = `SELECT ${groupExpr.replace(/m\./g, 't.')} AS k, MAX(${labelExpr.replace(/m\./g, 't.')}) AS lbl,
                    SUM(t.value) AS v_sum, AVG(t.value) AS v_avg, COUNT(*) AS rc
               FROM (SELECT DISTINCT ON (m.sku_id) m.sku_id, m.platform, m.value
                       FROM mvp_daily_metric m
                      WHERE m.metric_name = $1 AND m.platform = $2
                        AND m.date BETWEEN $3 AND $4
                        AND m.sku_id <> $5
                      ORDER BY m.sku_id, m.date DESC) t
               LEFT JOIN mvp_sku s ON s.id = t.sku_id`
  const params: unknown[] = [metric, platform, start, end, SHOP_SENTINEL]
  if (arg.parent?.category) {
    sql += ` WHERE COALESCE(NULLIF(s.category, ''), '未分类') = $${params.length + 1}`
    params.push(arg.parent.category)
  }
  sql += ` GROUP BY ${groupExpr.replace(/m\./g, 't.')} ORDER BY v_sum DESC NULLS LAST`
  const r = await pool.query<{ k: string; lbl: string | null; v_sum: string; v_avg: string; rc: string }>(sql, params)

  const total = r.rows.reduce((acc, row) => acc + num(row.v_sum), 0)
  const nodes: DrilldownNode[] = r.rows.map((row) => ({
    key: row.k ?? '未知',
    label: arg.level === 'sku' ? (row.lbl || row.k || '未知') : (row.k || '未知'),
    value_sum: num(row.v_sum),
    value_avg: num(row.v_avg),
    row_count: num(row.rc),
    share: total > 0 ? num(row.v_sum) / total : 0,
    has_children: arg.level !== 'sku',
  }))
  const asOfRow = await pool.query<{ as_of: Date }>(
    `SELECT MAX(date) AS as_of FROM mvp_daily_metric WHERE metric_name = $1 AND platform = $2`,
    [metric, platform],
  )
  return { ok: true, metric_name: metric, level: arg.level, as_of: iso(asOfRow.rows[0]?.as_of), total, nodes }
}

/**
 * D5) 漏斗: 曝光人数 → 点击人数 → 支付买家数 (转化率逐级算). 全店口径.
 *     缺某一级时该 stage value=null, step_rate 跳过.
 */
export async function funnel(
  range: AnalyticsRange, filter: AnalyticsFilter | undefined,
): Promise<AnalyticsFunnelResult> {
  const platform = filter?.platform || 'douyin'
  const { start, end } = resolveRange(range)
  const effFilter: AnalyticsFilter = { ...filter, platform }
  if (!effFilter.sku_id && !effFilter.category) effFilter.sku_id = SHOP_SENTINEL

  const stageDefs: { key: string; label: string; metric: string }[] = [
    { key: 'show', label: '商品曝光', metric: 'product_show_uv' },
    { key: 'click', label: '商品点击', metric: 'product_click_uv' },
    { key: 'pay', label: '支付买家', metric: 'buyer_count' },
  ]
  const stages: FunnelStage[] = []
  let prevVal: number | null = null
  let asOf: string | null = null
  for (const def of stageDefs) {
    // 三级均为罗盘 flow_source_funnel「近7天窗口」快照 — 跨日 SUM 会把重叠窗口
    // 重复计数 (30天买家显示 18 人的根因, 2026-06-11 审计), 改取窗口末日值
    const v = await metricScalar(def.metric, start, end, platform, effFilter, 'latest')
    const asOfRow = await getPgPool().query<{ as_of: Date }>(
      `SELECT MAX(date) AS as_of FROM mvp_daily_metric WHERE metric_name = $1 AND platform = $2`,
      [def.metric, platform],
    )
    const a = iso(asOfRow.rows[0]?.as_of)
    if (a && (!asOf || a < asOf)) asOf = a
    const step = prevVal != null && prevVal > 0 && v != null ? v / prevVal : null
    stages.push({ key: def.key, label: def.label, value: v, step_rate: step })
    if (v != null && v > 0) prevVal = v
  }
  return { ok: true, as_of: asOf, stages }
}

/**
 * D6) 排行榜: 某指标按 SKU 排序 (商品榜/货品结构). 排除 _SHOP_ 哨兵.
 */
export async function rank(arg: AnalyticsRankArg): Promise<AnalyticsRankResult> {
  const pool = getPgPool()
  const platform = arg.filter?.platform || 'douyin'
  const { start, end } = resolveRange(arg.range)
  const topN = arg.top_n && arg.top_n > 0 ? arg.top_n : 20
  const cat = arg.filter?.category

  // per-SKU 行 (gmv_paid 等) 是罗盘「近7天滚动窗口」快照值 — 跨日 SUM 会把重叠窗口
  // 重复计数 (单 SKU 虚高数倍, 2026-06-11 审计) → 每 SKU 取窗口内最新一日的值
  let sql = `SELECT t.sku_id, s.name, t.v
               FROM (SELECT DISTINCT ON (m.sku_id) m.sku_id, m.value AS v
                       FROM mvp_daily_metric m
                      WHERE m.metric_name = $1 AND m.platform = $2
                        AND m.date BETWEEN $3 AND $4
                        AND m.sku_id <> $5
                      ORDER BY m.sku_id, m.date DESC) t
               LEFT JOIN mvp_sku s ON s.id = t.sku_id`
  const params: unknown[] = [arg.metric_name, platform, start, end, SHOP_SENTINEL]
  if (cat) { sql += ` WHERE s.category = $${params.length + 1}`; params.push(cat) }
  sql += ` ORDER BY t.v DESC NULLS LAST LIMIT $${params.length + 1}`
  params.push(topN)
  const r = await pool.query<{ sku_id: string; name: string | null; v: string }>(sql, params)

  // 总量 (含未进 top 的, 算占比用) — 同口径: 每 SKU 末日值再合计
  let totalSql = `SELECT SUM(t.v) AS v
                    FROM (SELECT DISTINCT ON (m.sku_id) m.sku_id, m.value AS v
                            FROM mvp_daily_metric m
                           WHERE m.metric_name = $1 AND m.platform = $2
                             AND m.date BETWEEN $3 AND $4 AND m.sku_id <> $5
                           ORDER BY m.sku_id, m.date DESC) t
                    LEFT JOIN mvp_sku s ON s.id = t.sku_id`
  const totalParams: unknown[] = [arg.metric_name, platform, start, end, SHOP_SENTINEL]
  if (cat) { totalSql += ` WHERE s.category = $${totalParams.length + 1}`; totalParams.push(cat) }
  const totalRow = await pool.query<{ v: string }>(totalSql, totalParams)
  const total = num(totalRow.rows[0]?.v)

  const rows: RankRow[] = r.rows.map((row) => ({
    sku_id: row.sku_id,
    sku_name: row.name,
    value: num(row.v),
    share: total > 0 ? num(row.v) / total : 0,
  }))
  const asOfRow = await pool.query<{ as_of: Date }>(
    `SELECT MAX(date) AS as_of FROM mvp_daily_metric WHERE metric_name = $1 AND platform = $2`,
    [arg.metric_name, platform],
  )
  return { ok: true, metric_name: arg.metric_name, as_of: iso(asOfRow.rows[0]?.as_of), total, rows }
}

/**
 * D7) 5A 人群分层: A1-A5 当前快照 + 环比 + 总资产 + 行业排名 + TOP20/50/100 标杆
 *     + A3 蓄水专项 (覆盖率/流入率). 全店口径 (_SHOP_).
 */
export async function fiveA(
  range: AnalyticsRange, filter: AnalyticsFilter | undefined,
): Promise<AnalyticsFiveAResult> {
  const pool = getPgPool()
  const platform = filter?.platform || 'douyin'
  const { start, end, days } = resolveRange(range)
  const prev = prevWindow(start, days)
  const layerDefs: { layer: string; label: string; metric: string }[] = [
    { layer: 'a1', label: 'A1 认知', metric: 'asset_5a_a1' },
    { layer: 'a2', label: 'A2 吸引', metric: 'asset_5a_a2' },
    { layer: 'a3', label: 'A3 问询', metric: 'asset_5a_a3' },
    { layer: 'a4', label: 'A4 行动', metric: 'asset_5a_a4' },
    { layer: 'a5', label: 'A5 拥护', metric: 'asset_5a_a5' },
  ]
  const f: AnalyticsFilter = { platform, sku_id: SHOP_SENTINEL }
  const layers: FiveALayer[] = []
  let asOf: string | null = null
  for (const def of layerDefs) {
    const [v, pv] = await Promise.all([
      metricScalar(def.metric, start, end, platform, f, 'latest'),
      metricScalar(def.metric, prev.start, prev.end, platform, f, 'latest'),
    ])
    const delta = v != null && pv != null && pv !== 0 ? (v - pv) / Math.abs(pv) : null
    layers.push({ layer: def.layer, label: def.label, value: v, prev_value: pv, delta_pct: delta })
    const aRow = await pool.query<{ as_of: Date }>(
      `SELECT MAX(date) AS as_of FROM mvp_daily_metric WHERE metric_name = $1 AND platform = $2`,
      [def.metric, platform],
    )
    const a = iso(aRow.rows[0]?.as_of)
    if (a && (!asOf || a < asOf)) asOf = a
  }
  const [total, rankV, top20, top50, top100, a3cover, a3inflow] = await Promise.all([
    metricScalar('asset_5a_total', start, end, platform, f, 'latest'),
    metricScalar('industry_rank_5a', start, end, platform, f, 'latest'),
    benchmarkOf('asset_5a_total_top20', end),
    benchmarkOf('asset_5a_total_top50', end),
    benchmarkOf('asset_5a_total_top100', end),
    metricScalar('asset_5a_a3_cover', start, end, platform, f, 'latest'),
    metricScalar('asset_5a_a3_inflow_rate', start, end, platform, f, 'latest'),
  ])
  // benchmark top 表存的是 industry_top 值 (该档门槛); 取 industry_top 兜 avg
  const bmVal = (b: { top: number | null; avg: number | null }) => b.top ?? b.avg
  return {
    ok: true,
    as_of: asOf,
    layers,
    total,
    industry_rank: rankV != null ? Math.round(rankV) : null,
    benchmark: { top20: bmVal(top20), top50: bmVal(top50), top100: bmVal(top100) },
    a3_cover: a3cover,
    a3_inflow_rate: a3inflow,
  }
}

/**
 * D8) 投后表现 ("哪套内容真带货" 榜): pipeline.assets ad_metrics 解 ROI/GMV/完播率.
 *     ad_metrics 是 jsonb (record_ad_metrics 累积回传). LEFT JOIN mvp_sku 取 name.
 */
export async function assetPerf(limit: number): Promise<AnalyticsAssetPerfResult> {
  const pool = getPgPool()
  const r = await pool.query<{
    id: string; sku_id: string | null; sku_name: string | null; kind: string | null
    ad_metrics: Record<string, unknown> | null; created_at: Date | null
  }>(
    `SELECT a.id, a.sku_id, s.name AS sku_name, a.kind, a.ad_metrics, a.created_at
       FROM pipeline.assets a
       LEFT JOIN mvp_sku s ON s.id = a.sku_id
      WHERE a.ad_metrics IS NOT NULL AND a.ad_metrics <> '{}'::jsonb
      ORDER BY COALESCE((a.ad_metrics->>'roi')::numeric, 0) DESC NULLS LAST
      LIMIT $1`,
    [limit],
  )
  const pickNum = (m: Record<string, unknown> | null, ...keys: string[]): number | null => {
    if (!m) return null
    for (const k of keys) {
      const v = m[k]
      if (v != null) { const n = num(v); if (Number.isFinite(n)) return n }
    }
    return null
  }
  const rows: AssetPerfRow[] = r.rows.map((row) => ({
    asset_id: String(row.id),
    sku_id: row.sku_id,
    sku_name: row.sku_name,
    kind: row.kind,
    roi: pickNum(row.ad_metrics, 'roi', 'ROI'),
    gmv: pickNum(row.ad_metrics, 'gmv', 'gmv_paid', 'GMV'),
    ctr: pickNum(row.ad_metrics, 'ctr', 'click_rate'),
    cvr: pickNum(row.ad_metrics, 'cvr', 'conversion_rate'),
    completion_rate: pickNum(row.ad_metrics, 'completion_rate', 'finish_rate', 'play_finish_rate'),
    created_at: iso(row.created_at),
  }))
  return { ok: true, rows }
}


// ─────────────────────────── BI 2.0 通用维表读取 (14 张维表白名单) ───────────────────────────
// 每表: orderBy(默认排序) + dateCol(latestOnly 用的日期列)。SELECT * 但表名走白名单、
// orderBy 来自配置(非用户输入)、where 列名正则校验 + 值参数化 → 防 SQL 注入。
const DIM_WHITELIST: Record<string, { orderBy: string; dateCol?: string }> = {
  mvp_price_band_product:   { orderBy: 'rank ASC NULLS LAST', dateCol: 'date' },
  mvp_crowd_big8_profile:   { orderBy: 'stage_idx ASC, cover_cnt DESC NULLS LAST', dateCol: 'date' },
  mvp_author_daily_metric:  { orderBy: 'value DESC NULLS LAST', dateCol: 'date' },
  mvp_search_keyword_rank:  { orderBy: 'rank ASC NULLS LAST', dateCol: 'stat_date_end' },
  mvp_flow_source_metric:   { orderBy: 'value DESC NULLS LAST', dateCol: 'stat_date' },
  mvp_industry_bestseller:  { orderBy: 'rank ASC', dateCol: 'snapshot_date' },
  mvp_crowd_asset_trend:    { orderBy: 'date ASC', dateCol: 'date' },
  mvp_live_room_rank:       { orderBy: 'rank ASC', dateCol: 'date' },
  mvp_industry_author_rank: { orderBy: 'rank ASC', dateCol: 'snapshot_date' },
  mvp_brand_keyword:        { orderBy: 'association_cnt DESC NULLS LAST', dateCol: 'date' },
  mvp_shop_ticket:          { orderBy: 'create_date DESC NULLS LAST' },
  mvp_compete_product:      { orderBy: 'rank ASC', dateCol: 'date' },
  mvp_realtime_hotword:     { orderBy: 'rank ASC NULLS LAST', dateCol: 'date' },
  mvp_industry_benchmark:   { orderBy: 'date DESC', dateCol: 'date' },
  // migration 042: 服务健康(差评) + 流量入口
  mvp_negative_comment_tag: { orderBy: 'comment_count DESC NULLS LAST', dateCol: 'date' },
  mvp_comment_tag_agg:      { orderBy: 'aggr_count DESC NULLS LAST', dateCol: 'date' },
  mvp_flow_entry_structure: { orderBy: 'brand_type, dimension', dateCol: 'date' },
}

// ─────────────────────────── 内容效果 / 出片产能 (蓝图 §6.1) ───────────────────────────
// 读 pipeline schema(matrix_runs→audience_runs→scripts→assets)算内容引擎产能。
// 全 fail-open。投后回传覆盖(assets_with_metrics)若为 0 → 前端提示"去 record_ad_metrics 回传"。
const SCRIPT_KIND_LABEL: Record<string, string> = {
  video_soft_ad: '软广', video_planting: '种草', video_harvest: '收割',
  graphic_harvest: '图文收割', product_main_image: '主图', product_detail_page: '详情页',
}
const ASSET_TYPE_LABEL: Record<string, string> = {
  image: '分镜图', character_sheet: '角色定妆', image_first: '首帧',
  image_last: '尾帧', video: '视频',
}

export async function contentProduction(): Promise<import('@shared/types').AnalyticsContentProductionResult> {
  const empty = {
    ok: true as const, as_of: null,
    funnel: [] as import('@shared/types').ContentFunnelStage[],
    script_kinds: [] as import('@shared/types').ContentTypeSlice[],
    asset_types: [] as import('@shared/types').ContentTypeSlice[],
    timeline: [] as import('@shared/types').ContentTimePoint[],
    totals: { matrix_runs: 0, audience_runs: 0, scripts: 0, assets: 0, assets_adopted: 0, assets_with_metrics: 0 },
  }
  const pool = getPgPool()
  try {
    const [mr, ar, sc, asRow, kinds, types, tl] = await Promise.all([
      pool.query<{ n: string }>(`SELECT count(*) n FROM pipeline.matrix_runs`),
      pool.query<{ n: string }>(`SELECT count(*) n FROM pipeline.audience_runs`),
      pool.query<{ n: string; ad: string }>(`SELECT count(*) n, count(*) FILTER (WHERE status='adopted') ad FROM pipeline.scripts`),
      pool.query<{ n: string; ad: string; wm: string; mx: Date }>(
        `SELECT count(*) n, count(*) FILTER (WHERE status='adopted') ad,
                count(*) FILTER (WHERE ad_metrics IS NOT NULL AND ad_metrics <> '{}'::jsonb) wm,
                max(created_at) mx FROM pipeline.assets`),
      pool.query<{ k: string; n: string; ad: string }>(
        `SELECT COALESCE(kind,'(未分类)') k, count(*) n, count(*) FILTER (WHERE status='adopted') ad
           FROM pipeline.scripts GROUP BY kind ORDER BY count(*) DESC`),
      pool.query<{ at: string; n: string; ad: string }>(
        `SELECT COALESCE(asset_type,'(未分类)') at, count(*) n, count(*) FILTER (WHERE status='adopted') ad
           FROM pipeline.assets GROUP BY asset_type ORDER BY count(*) DESC`),
      pool.query<{ wk: Date; n: string }>(
        `SELECT date_trunc('week', created_at)::date wk, count(*) n
           FROM pipeline.assets GROUP BY 1 ORDER BY 1`),
    ])
    const totals = {
      matrix_runs: num(mr.rows[0]?.n), audience_runs: num(ar.rows[0]?.n),
      scripts: num(sc.rows[0]?.n), assets: num(asRow.rows[0]?.n),
      assets_adopted: num(asRow.rows[0]?.ad), assets_with_metrics: num(asRow.rows[0]?.wm),
    }
    return {
      ok: true,
      as_of: iso(asRow.rows[0]?.mx),
      funnel: [
        { key: 'matrix', label: '卖点矩阵', count: totals.matrix_runs },
        { key: 'audience', label: '人群报告', count: totals.audience_runs },
        { key: 'scripts', label: '脚本', count: totals.scripts },
        { key: 'assets', label: '素材', count: totals.assets },
      ],
      script_kinds: kinds.rows.map((r) => ({ key: r.k, label: SCRIPT_KIND_LABEL[r.k] || r.k, count: num(r.n), adopted: num(r.ad) })),
      asset_types: types.rows.map((r) => ({ key: r.at, label: ASSET_TYPE_LABEL[r.at] || r.at, count: num(r.n), adopted: num(r.ad) })),
      timeline: tl.rows.map((r) => ({ week: dateStr(r.wk), count: num(r.n) })),
      totals,
    }
  } catch (e) {
    return { ...empty, ok: false, error: (e as Error).message }
  }
}

export async function dimTable(arg: {
  table: string; latestOnly?: boolean; range?: AnalyticsRange; limit?: number; where?: Record<string, string | number>
}): Promise<{ ok: boolean; table: string; columns: string[]; rows: Record<string, unknown>[]; error?: string }> {
  const cfg = DIM_WHITELIST[arg.table]
  if (!cfg) return { ok: false, table: arg.table, columns: [], rows: [], error: 'table_not_whitelisted' }
  const pool = getPgPool()
  const limit = arg.limit && arg.limit > 0 ? Math.min(arg.limit, 500) : 100
  const params: unknown[] = []
  const wh: string[] = []
  if (arg.range && cfg.dateCol) {
    // 榜单随全局时间窗动：取"截至所选时段末的最新一日"快照（<= end 比 BETWEEN 稳，窄/旧窗口不会空）。
    // 维表是日快照、按窗口聚合需逐表特定语义，这里只让快照随窗口末动 + 前端标注，不伪装成窗口聚合。
    const { end } = resolveRange(arg.range)
    params.push(end)
    wh.push(`${cfg.dateCol} = (SELECT MAX(${cfg.dateCol}) FROM ${arg.table} WHERE ${cfg.dateCol} <= $${params.length})`)
  } else if (arg.latestOnly && cfg.dateCol) {
    wh.push(`${cfg.dateCol} = (SELECT MAX(${cfg.dateCol}) FROM ${arg.table})`)
  }
  if (arg.where) {
    for (const [k, v] of Object.entries(arg.where)) {
      if (/^[a-z_][a-z0-9_]*$/.test(k)) { params.push(v); wh.push(`${k} = $${params.length}`) }
    }
  }
  let sql = `SELECT * FROM ${arg.table}`
  if (wh.length) sql += ' WHERE ' + wh.join(' AND ')
  sql += ` ORDER BY ${cfg.orderBy} LIMIT ${limit}`
  try {
    const r = await pool.query(sql, params)
    const columns = (r.fields || []).map((f) => f.name)
    return { ok: true, table: arg.table, columns, rows: r.rows as Record<string, unknown>[] }
  } catch (e) {
    return { ok: false, table: arg.table, columns: [], rows: [], error: (e as Error).message }
  }
}
