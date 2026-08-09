// src/main/economics-queries.ts
//
// 经济账（BI 第 4 面，2026-06-11）取数层: 全部 getPgPool() 直查 accounting schema
// (+ mvp_sku / mvp_daily_metric). renderer → IPC → 这里, 与 analytics-queries 同链路.
//
// ★ 铁律: cost_items / product_price_list 一律硬编码 visibility = ANY(ARRAY['public','shared'])
// （员工口径）。绝不查 'real' 行、绝不引入 passphrase —— 老板真实成本只走聊天 MCP tool
// (query_costs / compute_margin 的 view='real')。
//
// 日期有效性过滤统一: is_active AND valid_from <= CURRENT_DATE AND (valid_to IS NULL OR
// valid_to >= CURRENT_DATE)。
//
// 算账口径镜像 KE _margin_core (services/knowledge-engine/app/services/accounting_tool.py):
//   - 仅 category IN ('product','logistics') 计成本 (partner_quote 仅比价, 排除)
//   - 每件成本 = unit_cost / quantity_per_unit; 共享行 (sku_id IS NULL) 对每 SKU 都生效
//   - channel_fee = sale*rate; net = sale-cost-fee; margin = net/sale (sale<=0 → null);
//     breakeven_price = cost/(1-rate); breakeven_roas = margin>0 ? 1/margin : null
//
// fail-open: 查空返空 / null, 不抛 (handler 层再兜一层 try/catch 返合法空骨架)。

import { getPgPool } from './pg-client'
import { resolveRange } from './analytics-queries'
import type {
  AnalyticsRange,
  EconOverviewRow, EconOverviewResult,
  EconBarcodeRow, EconBarcodesResult,
  EconChannelCostRow, EconChannelCompareResult, EconDouyinRef,
  EconCompositionArg, EconCompositionResult, EconChannelComponentRow, EconDouyinCostRow,
  EconLogisticsQuoteArg, EconLogisticsQuoteResult,
  EconLogisticsProvincesResult,
  EconProfitRankRow, EconProfitRankResult,
} from '@shared/types'

// pg 的 numeric 返回 string → number; 复制自 analytics-queries.ts (那边未导出)
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : 0
}
const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined) return null
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return Number.isFinite(n) ? n : null
}

// 当前有效行 (日期有效性) 的 SQL 片段; 表别名由调用处拼
const validNow = (alias: string): string =>
  `${alias}.is_active AND ${alias}.valid_from <= CURRENT_DATE AND (${alias}.valid_to IS NULL OR ${alias}.valid_to >= CURRENT_DATE)`

// ★ 员工口径 visibility 过滤 —— 硬编码, 不参数化, 不出现 'real'
const empVisibility = (alias: string): string =>
  `${alias}.visibility = ANY(ARRAY['public','shared'])`

// ─────────────────────────── 共用小核: 抖音扣点 + 单 SKU 经济账 ───────────────────────────

// 抖音扣点: channel_fees 当前生效的 percentage 最新行; 查不到兜底 5% (镜像 KE fallback)
async function douyinFeeRate(): Promise<{ rate: number; source: 'channel_fees' | 'default' }> {
  const pool = getPgPool()
  const r = await pool.query<{ fee_rate: string }>(
    `SELECT f.fee_rate
       FROM accounting.channel_fees f
      WHERE f.channel = 'douyin' AND f.fee_type = 'percentage'
        AND ${validNow('f')}
      ORDER BY f.valid_from DESC
      LIMIT 1`,
  )
  const rate = numOrNull(r.rows[0]?.fee_rate)
  if (rate != null) return { rate, source: 'channel_fees' }
  return { rate: 0.05, source: 'default' }
}

interface SkuEconCore {
  sku_id: string
  sku_name: string | null
  price_min: number | null
  price_max: number | null
  unit_cost_total: number | null
  shared_cost_total: number | null
  cost_item_count: number
  has_own_costs: boolean
  channel_fee: number | null
  net_profit: number | null
  margin_pct: number | null
  breakeven_price: number | null
  breakeven_roas: number | null
}

/**
 * 给一批 SKU 算员工口径经济账 (sale=price_min, qty=1, 镜像 KE _margin_core).
 * skuIds 省略 = 全部 active SKU (id<>'_SHOP_'); 给定 = 仅这些 (不限 status).
 * 两条 SQL (成本 GROUP BY + mvp_sku) + JS 拼算, 不 N+1.
 */
async function skuEconCore(skuIds?: string[]): Promise<{
  rows: SkuEconCore[]
  fee_rate: number
  fee_rate_source: 'channel_fees' | 'default'
}> {
  const pool = getPgPool()

  // 成本行: 一条查所有 (own + 共享 sku_id IS NULL), 员工口径 + 当前有效 + 仅 product/logistics
  let costSql = `SELECT c.sku_id,
                        COUNT(*)::int AS n,
                        SUM(c.unit_cost / c.quantity_per_unit) AS total
                   FROM accounting.cost_items c
                  WHERE ${validNow('c')}
                    AND ${empVisibility('c')}
                    AND c.category IN ('product','logistics')`
  const costParams: unknown[] = []
  if (skuIds) {
    costParams.push(skuIds)
    costSql += ` AND (c.sku_id = ANY($1) OR c.sku_id IS NULL)`
  }
  costSql += ' GROUP BY c.sku_id'

  let skuSql = `SELECT id, name, price_min, price_max FROM mvp_sku WHERE id <> '_SHOP_'`
  const skuParams: unknown[] = []
  if (skuIds) {
    skuParams.push(skuIds)
    skuSql += ` AND id = ANY($1)`
  } else {
    skuSql += ` AND status = 'active'`
  }
  skuSql += ' ORDER BY id'

  const [feeInfo, costRows, skuRows] = await Promise.all([
    douyinFeeRate(),
    pool.query<{ sku_id: string | null; n: number; total: string | null }>(costSql, costParams),
    pool.query<{ id: string; name: string | null; price_min: string | null; price_max: string | null }>(skuSql, skuParams),
  ])

  const rate = feeInfo.rate
  let sharedTotal = 0
  let sharedCount = 0
  const ownCost = new Map<string, { n: number; total: number }>()
  for (const row of costRows.rows) {
    if (row.sku_id == null) {
      sharedTotal += num(row.total)
      sharedCount += Number(row.n) || 0
    } else {
      ownCost.set(row.sku_id, { n: Number(row.n) || 0, total: num(row.total) })
    }
  }

  const rows: SkuEconCore[] = skuRows.rows.map((s) => {
    const own = ownCost.get(s.id)
    const itemCount = (own?.n || 0) + sharedCount
    // 缺自有成本行 → 成本 null (共享兜底行「默认运费/包材」恒在, 只靠它们会把缺成本 SKU
    // 算成 ~8 元成本的虚高毛利排到榜首); 有自有行 → own + 共享
    const cost = own ? own.total + sharedTotal : null
    const rawSale = numOrNull(s.price_min)
    // 抓价失败会把 price_min 写成 0 — 0 售价算出"净利 -17.5"是假数, 经济字段全 null
    const sale = rawSale != null && rawSale > 0 ? rawSale : null
    const fee = sale != null ? sale * rate : null
    const net = sale != null && cost != null && fee != null ? sale - cost - fee : null
    const margin = net != null && sale != null ? net / sale : null
    return {
      sku_id: s.id,
      sku_name: s.name ?? null,
      price_min: rawSale,
      price_max: numOrNull(s.price_max),
      unit_cost_total: cost,
      shared_cost_total: own ? sharedTotal : null,
      cost_item_count: itemCount,
      has_own_costs: !!own,
      channel_fee: fee,
      net_profit: net,
      margin_pct: margin,
      breakeven_price: cost != null && rate < 1 ? cost / (1 - rate) : null,
      breakeven_roas: margin != null && margin > 0 ? 1 / margin : null,
    }
  })
  return { rows, fee_rate: rate, fee_rate_source: feeInfo.source }
}

// ─────────────────────────── 1) 经济总览 ───────────────────────────

export async function econOverview(): Promise<EconOverviewResult> {
  const pool = getPgPool()
  const [core, compRows, priceAsOfRow] = await Promise.all([
    skuEconCore(),
    pool.query<{ sku_id: string }>(
      `SELECT DISTINCT sku_id FROM accounting.sku_components WHERE is_active`,
    ),
    // 售价新鲜度: 抖店 g-list 每日抓挂牌价写 mvp_sku, session 过期会静默停更 — UI 标陈旧
    pool.query<{ t: Date | null }>(`SELECT MAX(updated_at) AS t FROM mvp_sku WHERE id <> '_SHOP_'`),
  ])
  const hasComp = new Set(compRows.rows.map((r) => r.sku_id))
  const rows: EconOverviewRow[] = core.rows.map((r) => ({
    ...r,
    has_components: hasComp.has(r.sku_id),
  }))
  // margin_pct DESC NULLS LAST
  rows.sort((a, b) => {
    if (a.margin_pct == null && b.margin_pct == null) return 0
    if (a.margin_pct == null) return 1
    if (b.margin_pct == null) return -1
    return b.margin_pct - a.margin_pct
  })
  const pa = priceAsOfRow.rows[0]?.t
  return {
    ok: true,
    rows,
    fee_rate: core.fee_rate,
    fee_rate_source: core.fee_rate_source,
    as_of: new Date().toISOString(),
    price_as_of: pa instanceof Date ? pa.toISOString() : (pa ? String(pa) : null),
  }
}

// ─────────────────────────── 2) 工厂单品 (条码) 清单 ───────────────────────────

export async function econBarcodes(): Promise<EconBarcodesResult> {
  const pool = getPgPool()
  const r = await pool.query<{
    barcode: string; product_name: string; grade: string | null; spec: string | null
    unit_price: string | null; vendor: string
    channels: string[] | null; has_weight: boolean; sku_ids: string[] | null
  }>(
    `SELECT p.barcode, p.product_name, p.grade, p.spec, p.unit_price, p.vendor,
            c.channels, (w.barcode IS NOT NULL) AS has_weight, k.sku_ids
       FROM accounting.product_price_list p
       LEFT JOIN (
         SELECT barcode, array_agg(DISTINCT channel) AS channels
           FROM accounting.channel_product_costs
          WHERE is_active AND barcode IS NOT NULL
          GROUP BY barcode
       ) c ON c.barcode = p.barcode
       LEFT JOIN (
         SELECT DISTINCT barcode
           FROM accounting.product_weight_list
          WHERE is_active AND barcode IS NOT NULL AND bottle_weight_g IS NOT NULL
       ) w ON w.barcode = p.barcode
       LEFT JOIN (
         SELECT barcode, array_agg(DISTINCT sku_id) AS sku_ids
           FROM accounting.sku_components
          WHERE is_active
          GROUP BY barcode
       ) k ON k.barcode = p.barcode
      WHERE p.barcode IS NOT NULL
        AND ${validNow('p')}
        AND ${empVisibility('p')}
      ORDER BY p.vendor, p.product_name`,
  )
  const rows: EconBarcodeRow[] = r.rows.map((row) => ({
    barcode: row.barcode,
    product_name: row.product_name,
    grade: row.grade ?? null,
    spec: row.spec ?? null,
    unit_price: numOrNull(row.unit_price),
    vendor: row.vendor,
    channels: row.channels || [],
    has_weight: row.has_weight === true,
    sku_ids: row.sku_ids || [],
  }))
  return { ok: true, rows }
}

// ─────────────────────────── 3) 渠道对比 ───────────────────────────

export async function econChannelCompare(barcode: string): Promise<EconChannelCompareResult> {
  const pool = getPgPool()

  const [cpc, ppl, comps] = await Promise.all([
    // 渠道账行: jd_self 毛保供货制 / jd_pop 大多无 breakeven/actual —— 缺数据原样 null, 不兜底编数
    pool.query<Record<string, unknown>>(
      `SELECT channel, qty, factory_price, breakeven_price, actual_price,
              components->>'日常'   AS daily_price,
              components->>'大促'   AS promo_price,
              components->>'活动'   AS activity_price,
              components->>'利润'   AS profit,
              components->>'利润率' AS profit_rate,
              components->>'毛保'   AS gross_guarantee,
              components->>'推广费' AS promo_fee
         FROM accounting.channel_product_costs
        WHERE barcode = $1 AND is_active
        ORDER BY channel, qty`,
      [barcode],
    ),
    pool.query<{ unit_price: string | null; case_price: string | null; pack_size: number | null; spec: string | null }>(
      `SELECT p.unit_price, p.case_price, p.pack_size, p.spec
         FROM accounting.product_price_list p
        WHERE p.barcode = $1
          AND ${validNow('p')}
          AND ${empVisibility('p')}
        ORDER BY p.valid_from DESC
        LIMIT 1`,
      [barcode],
    ),
    pool.query<{ sku_id: string }>(
      `SELECT DISTINCT sku_id FROM accounting.sku_components WHERE barcode = $1 AND is_active`,
      [barcode],
    ),
  ])

  const rows: EconChannelCostRow[] = cpc.rows.map((row) => ({
    channel: String(row.channel),
    qty: numOrNull(row.qty),
    factory_price: numOrNull(row.factory_price),
    breakeven_price: numOrNull(row.breakeven_price),
    actual_price: numOrNull(row.actual_price),
    daily_price: numOrNull(row.daily_price),
    promo_price: numOrNull(row.promo_price),
    activity_price: numOrNull(row.activity_price),
    profit: numOrNull(row.profit),
    profit_rate: numOrNull(row.profit_rate),
    gross_guarantee: numOrNull(row.gross_guarantee),
    promo_fee: numOrNull(row.promo_fee),
  }))

  const p = ppl.rows[0]
  const priceList = p
    ? {
        unit_price: numOrNull(p.unit_price),
        case_price: numOrNull(p.case_price),
        pack_size: p.pack_size != null ? Number(p.pack_size) : null,
        spec: p.spec ?? null,
      }
    : null

  // 抖音参考: 挂这个条码的 mvp_sku, econOverview 同口径 (量小, skuEconCore 子集查询)
  let douyinRefs: EconDouyinRef[] = []
  const skuIds = comps.rows.map((r) => r.sku_id)
  if (skuIds.length > 0) {
    const core = await skuEconCore(skuIds)
    douyinRefs = core.rows.map((r) => ({
      sku_id: r.sku_id,
      sku_name: r.sku_name,
      price_min: r.price_min,
      unit_cost_total: r.unit_cost_total,
      margin_pct: r.margin_pct,
    }))
  }

  return { ok: true, barcode, rows, price_list: priceList, douyin_refs: douyinRefs }
}

// ─────────────────────────── 4) 成本构成 ───────────────────────────

// components jsonb key 白名单分类 (渠道账 Excel 口径)
const AMOUNT_KEYS = new Set(['快递费', '运费', '到户快递费', '税额', '推广费', '快递包材', '发货成本', '人工分拣', '利润', '毛保'])
const RATE_KEYS = new Set(['税点', '服务费率', '交易返点比例', '交易服务费率', '运营支持费率', '利润率'])
const PRICE_KEYS = new Set(['日常', '活动', '大促', '100ml价'])

export async function econComposition(arg: EconCompositionArg): Promise<EconCompositionResult> {
  if (!arg.barcode && !arg.sku_id) {
    return { ok: false, error: 'barcode_or_sku_id_required' }
  }
  const pool = getPgPool()
  const out: EconCompositionResult = { ok: true }

  if (arg.barcode) {
    out.barcode = arg.barcode
    const r = await pool.query<{ channel: string; qty: string | null; key: string; value: string | null }>(
      `SELECT c.channel, c.qty, e.key, e.value
         FROM accounting.channel_product_costs c,
              jsonb_each_text(c.components) e
        WHERE c.barcode = $1 AND c.is_active
        ORDER BY c.channel, c.qty, e.key`,
      [arg.barcode],
    )
    const sections = { amounts: [] as EconChannelComponentRow[], rates: [] as EconChannelComponentRow[], prices: [] as EconChannelComponentRow[], other: [] as EconChannelComponentRow[] }
    for (const row of r.rows) {
      const item: EconChannelComponentRow = {
        channel: row.channel,
        qty: numOrNull(row.qty),
        key: row.key,
        value: numOrNull(row.value),
      }
      if (AMOUNT_KEYS.has(row.key)) sections.amounts.push(item)
      else if (RATE_KEYS.has(row.key)) sections.rates.push(item)
      else if (PRICE_KEYS.has(row.key)) sections.prices.push(item)
      else sections.other.push(item)
    }
    out.channel_sections = sections
  }

  if (arg.sku_id) {
    out.sku_id = arg.sku_id
    // 抖音路: cost_items 明细 (同 econOverview 过滤: 员工口径 + 当前有效 + 仅 product/logistics)
    const r = await pool.query<{ category: string; item_name: string; unit_cost_each: string | null; is_shared: boolean }>(
      `SELECT c.category, c.item_name,
              (c.unit_cost / c.quantity_per_unit) AS unit_cost_each,
              (c.sku_id IS NULL) AS is_shared
         FROM accounting.cost_items c
        WHERE (c.sku_id = $1 OR c.sku_id IS NULL)
          AND ${validNow('c')}
          AND ${empVisibility('c')}
          AND c.category IN ('product','logistics')
        ORDER BY c.category, c.item_name`,
      [arg.sku_id],
    )
    const items: EconDouyinCostRow[] = r.rows.map((row) => ({
      category: row.category,
      item_name: row.item_name,
      unit_cost_each: numOrNull(row.unit_cost_each),
      is_shared: row.is_shared === true,
    }))
    out.douyin_items = items
  }

  return out
}

// ─────────────────────────── 5) 物流报价测算 ───────────────────────────

const BIG_WEIGHT_NOTE =
  '>3KG = 2-3KG 档基础价 + 超出部分按实际重量×续重单价（老板确认 2026-06-11：按实际重量核算，不整KG进位）'

export async function econLogisticsQuote(arg: EconLogisticsQuoteArg): Promise<EconLogisticsQuoteResult> {
  const pool = getPgPool()
  const dest = arg.dest_province
  const missingWeights: string[] = []

  const base: EconLogisticsQuoteResult = {
    ok: false,
    weight_kg: null,
    weight_source: null,
    dest_province: dest,
    price: null,
    tier: null,
    extra_per_kg: null,
    missing_weights: missingWeights,
    carrier: null,
  }
  if (!dest) return { ...base, error: 'dest_province_required' }

  // ① 重量解析: 显式 > sku_components 配方合计 > barcode 单件×qty
  let kg: number | null = null
  let source: EconLogisticsQuoteResult['weight_source'] = null
  if (typeof arg.weight_kg === 'number' && arg.weight_kg > 0) {
    kg = arg.weight_kg
    source = 'explicit'
  } else if (arg.sku_id) {
    const r = await pool.query<{ barcode: string; qty: string; bottle_weight_g: string | null }>(
      `SELECT sc.barcode, sc.qty, w.bottle_weight_g
         FROM accounting.sku_components sc
         LEFT JOIN (
           SELECT DISTINCT ON (barcode) barcode, bottle_weight_g
             FROM accounting.product_weight_list
            WHERE is_active AND barcode IS NOT NULL AND bottle_weight_g IS NOT NULL
            ORDER BY barcode, created_at DESC
         ) w ON w.barcode = sc.barcode
        WHERE sc.sku_id = $1 AND sc.is_active`,
      [arg.sku_id],
    )
    if (r.rows.length === 0) return { ...base, error: 'no_components_for_sku' }
    let grams = 0
    let anyWeight = false
    for (const row of r.rows) {
      const g = numOrNull(row.bottle_weight_g)
      if (g == null) {
        missingWeights.push(row.barcode)
        continue
      }
      anyWeight = true
      grams += num(row.qty) * g
    }
    if (!anyWeight) return { ...base, error: 'no_weight_data' }
    kg = grams / 1000
    source = 'sku_components'
  } else if (arg.barcode) {
    const r = await pool.query<{ bottle_weight_g: string | null }>(
      `SELECT bottle_weight_g
         FROM accounting.product_weight_list
        WHERE barcode = $1 AND is_active AND bottle_weight_g IS NOT NULL
        ORDER BY created_at DESC
        LIMIT 1`,
      [arg.barcode],
    )
    const g = numOrNull(r.rows[0]?.bottle_weight_g)
    if (g == null) {
      missingWeights.push(arg.barcode)
      return { ...base, error: 'no_weight_data' }
    }
    const qty = typeof arg.qty === 'number' && arg.qty > 0 ? arg.qty : 1
    kg = (g / 1000) * qty
    source = 'barcode'
  } else {
    return { ...base, error: 'weight_or_sku_or_barcode_required' }
  }

  base.weight_kg = kg
  base.weight_source = source

  // ② 档位匹配
  if (kg > 3) {
    // >3KG: 2-3KG 档 (weight_from_kg=2 的 per_order 行) + (kg-3) 按实际重量 × 续重单价
    const [baseTier, extraRow] = await Promise.all([
      pool.query<{ price: string; weight_from_kg: string; weight_to_kg: string | null; carrier: string | null }>(
        `SELECT l.price, l.weight_from_kg, l.weight_to_kg, l.carrier
           FROM accounting.logistics_price_list l
          WHERE l.dest_province = $1 AND ${validNow('l')}
            AND l.price_basis = 'per_order' AND l.weight_from_kg = 2
          LIMIT 1`,
        [dest],
      ),
      pool.query<{ price: string; carrier: string | null }>(
        `SELECT l.price, l.carrier
           FROM accounting.logistics_price_list l
          WHERE l.dest_province = $1 AND ${validNow('l')}
            AND l.price_basis = 'per_kg_extra'
          LIMIT 1`,
        [dest],
      ),
    ])
    const bt = baseTier.rows[0]
    const ex = extraRow.rows[0]
    if (!bt || !ex) return { ...base, error: 'tier_not_found' }
    const extraPerKg = num(ex.price)
    return {
      ...base,
      ok: true,
      price: Math.round((num(bt.price) + (kg - 3) * extraPerKg) * 100) / 100,
      tier: { from: num(bt.weight_from_kg), to: numOrNull(bt.weight_to_kg) },
      extra_per_kg: extraPerKg,
      formula_note: BIG_WEIGHT_NOTE,
      carrier: bt.carrier ?? ex.carrier ?? null,
    }
  }

  const tier = await pool.query<{ price: string; weight_from_kg: string; weight_to_kg: string | null; carrier: string | null }>(
    `SELECT l.price, l.weight_from_kg, l.weight_to_kg, l.carrier
       FROM accounting.logistics_price_list l
      WHERE l.dest_province = $1 AND ${validNow('l')}
        AND l.price_basis = 'per_order'
        AND l.weight_from_kg < $2 AND (l.weight_to_kg IS NULL OR l.weight_to_kg >= $2)
      ORDER BY l.weight_from_kg
      LIMIT 1`,
    [dest, kg],
  )
  const t = tier.rows[0]
  if (!t) return { ...base, error: 'tier_not_found' }
  return {
    ...base,
    ok: true,
    price: num(t.price),
    tier: { from: num(t.weight_from_kg), to: numOrNull(t.weight_to_kg) },
    carrier: t.carrier ?? null,
  }
}

// ─────────────────────────── 6) 物流目的省清单 ───────────────────────────

// 省名有非标值 (如 '内蒙：呼和浩特 包头 赤峰…' / '四川甘孜、凉山、阿坝'), 原样返回让 UI
// 直接显示, 不归一化.
export async function econLogisticsProvinces(): Promise<EconLogisticsProvincesResult> {
  const pool = getPgPool()
  const [prov, orig, carr] = await Promise.all([
    pool.query<{ v: string }>(
      `SELECT DISTINCT dest_province AS v FROM accounting.logistics_price_list WHERE is_active ORDER BY 1`,
    ),
    pool.query<{ v: string }>(
      `SELECT DISTINCT origin AS v FROM accounting.logistics_price_list WHERE is_active ORDER BY 1`,
    ),
    pool.query<{ v: string }>(
      `SELECT DISTINCT carrier AS v FROM accounting.logistics_price_list WHERE is_active AND carrier IS NOT NULL ORDER BY 1`,
    ),
  ])
  return {
    ok: true,
    provinces: prov.rows.map((r) => r.v),
    origins: orig.rows.map((r) => r.v),
    carriers: carr.rows.map((r) => r.v),
  }
}

// ─────────────────────────── 7) 毛利×销售联动 (估算) ───────────────────────────

const ESTIMATE_NOTE = '估算 = SKU 近7天滚动GMV（罗盘窗口快照·窗口内最新值）× 单件毛利率（员工口径成本），未扣广告费/退款，仅供排序参考'

export async function econProfitRank(range: AnalyticsRange): Promise<EconProfitRankResult> {
  const pool = getPgPool()
  const { start, end } = resolveRange(range)
  // per-SKU gmv_paid 行是罗盘「近7天滚动窗口」快照 — 跨日 SUM 会把重叠窗口重复
  // 计数 (2026-06-11 审计) → 每 SKU 取窗口内最新一日的窗口值
  const gmvRows = await pool.query<{ sku_id: string; name: string | null; gmv: string; last_d: string | Date }>(
    `SELECT t.sku_id, s.name, t.gmv, t.last_d
       FROM (SELECT DISTINCT ON (m.sku_id) m.sku_id, m.value AS gmv, m.date AS last_d
               FROM mvp_daily_metric m
              WHERE m.metric_name = 'gmv_paid' AND m.sku_id <> '_SHOP_'
                AND m.platform = $3
                AND m.date BETWEEN $1 AND $2
              ORDER BY m.sku_id, m.date DESC) t
       LEFT JOIN mvp_sku s ON s.id = t.sku_id`,
    [start, end, 'douyin'],
  )
  if (gmvRows.rows.length === 0) {
    return { ok: true, rows: [], estimate_note: ESTIMATE_NOTE, as_of: null }
  }
  const skuIds = gmvRows.rows.map((r) => r.sku_id)
  const core = await skuEconCore(skuIds)
  const marginMap = new Map(core.rows.map((r) => [r.sku_id, r.margin_pct]))

  let asOf: string | null = null
  const rows: EconProfitRankRow[] = gmvRows.rows.map((r) => {
    const gmv = num(r.gmv)
    const margin = marginMap.get(r.sku_id) ?? null
    if (r.last_d) {
      const d = r.last_d instanceof Date ? r.last_d.toISOString() : String(r.last_d)
      if (!asOf || d > asOf) asOf = d
    }
    return {
      sku_id: r.sku_id,
      sku_name: r.name ?? null,
      gmv,
      margin_pct: margin,
      est_gross_profit: margin != null ? gmv * margin : null,
    }
  })
  rows.sort((a, b) => {
    if (a.est_gross_profit == null && b.est_gross_profit == null) return 0
    if (a.est_gross_profit == null) return 1
    if (b.est_gross_profit == null) return -1
    return b.est_gross_profit - a.est_gross_profit
  })
  return { ok: true, rows, estimate_note: ESTIMATE_NOTE, as_of: asOf }
}
