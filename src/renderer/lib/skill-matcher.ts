// 技能确定性匹配器 (流内技能交互, 2026-06-11)
//
// 输入老板原话 → 纯关键词/正则匹配 (不调 LLM) → 返回最多 3 个候选技能 + 参数预填。
// ChatLayout.handleUserSend 用它决定"拦下来出建议卡"还是"直接发送"；
// SkillSuggestCard 进 form 态时再调一次拿对应技能的 prefill。
//
// 路由硬规则 (对齐 CLAUDE.md「诊断」路由):
// - 句中含「包」类词 (人群包/候选包/提纯/适不适合投/圈的人/裸"包"…) →
//   audience-pack-diagnosis 必须是第一候选 (+100 硬加分), diagnose 工具绝不出现。
// - 句中含「诊断|提纯|适不适合」时 crowd-sop 让位 (整个不出现)。
// - 「写脚本」只出 script-writer, 绝不出 sku-pipeline (两组关键词天然不相交)。

import { SKILL_REGISTRY, type SkillDef } from './skill-registry'

export interface SkillMatch {
  skill: SkillDef
  score: number
  /** 按该 skill 的 inputs key 预填 (SKU 提取 / 自由文本主输入填整句原话) */
  prefill: Record<string, string>
}

/** 纯响应词 (整句等于其一 → 不拦截, 直接放行给 claude) */
const RESPONSE_WORDS = new Set([
  '继续', '重来', '重跑', '好的', '好', 'ok', '可以', '不行', '通过',
  '赞', '进下一步', '满意', '结束', '收工', '跳过',
])

/** SKU 提取: SKU-375753-0001 / sku_375753_0001 / SKU375753 等 → 规范成大写 SKU- 前缀 */
const SKU_RE = /SKU[-_]?(\d{3,8})(?:[-_](\d{2,6}))?/i

export function extractSkuId(text: string): string | null {
  const m = SKU_RE.exec(text)
  if (!m) return null
  return `SKU-${m[1]}${m[2] ? `-${m[2]}` : ''}`
}

/**
 * 裸「包」字命中守卫: 排除 包材/包装/包邮/包裹 (cost-luru 等语境的误伤),
 * 排除 打包/面包/背包/书包/钱包 前缀。人群包语境 (这个包/候选包/X包) 正常命中。
 */
const BARE_PACK_RE = /(?<![打面背书钱])包(?!材|装|邮|裹)/

/** 每条规则: skill id + 一组有区分度的 pattern; 命中 1 个 = 候选, 多命中加分 */
interface MatchRule {
  id: string
  patterns: RegExp[]
  /** 每个命中 pattern 的加分 (默认 10; 弱信号给低分) */
  perHit?: number
}

// 注意: 规则顺序 = 同分时的展示顺序 (sort 稳定), 业务技能在前
const RULES: MatchRule[] = [
  {
    // 「包」类词命中时另有 +100 硬加分 (见 matchSkills), 保证第一候选
    id: 'audience-pack-diagnosis',
    patterns: [
      /人群包|候选包|这个包/,
      /提纯/,
      /适不适合投?/,
      /圈的人/,
      /地域寻味人|diyu_xunwei|baseline_a4|行业\s*A4/i,
      BARE_PACK_RE,
    ],
  },
  {
    // 句含「诊断|提纯|适不适合」时整条让位给 audience-pack-diagnosis (见 matchSkills)
    id: 'crowd-sop',
    patterns: [/圈(一个)?.*(人群|受众)/, /圈人/, /受众咋定/],
  },
  {
    id: 'selling-point-finder',
    patterns: [/卖点/, /产品力/, /有啥好讲/],
  },
  {
    // 「写脚本」绝不出 sku-pipeline (sku-pipeline 关键词组与此不相交)
    id: 'script-writer',
    patterns: [/写.*(脚本|话术|文案)/, /直播话术/, /图文文案/, /详情页文案/],
  },
  {
    id: 'sku-pipeline',
    patterns: [/全链路/, /出片/, /跑通/, /一条龙/, /完整流程/],
  },
  {
    // 「分析」单词太泛: 必须伴随 SKU 字样或专属词
    id: 'product-analysis',
    patterns: [/健康度/, /卖得咋样/, /还能不能推|还能推不/, /体检/, /分析.*SKU/i],
  },
  {
    id: 'daily-store-pulse',
    patterns: [/今日大盘/, /店铺.*(咋样|怎么样|日报|脉搏)/, /大盘/],
  },
  {
    id: 'competitor-product-research',
    patterns: [/竞品/, /对标/, /淘宝.*(调研|扒|看看)/],
  },
  {
    id: 'video-reverse',
    patterns: [/反推/, /拆解.*视频/, /(视频|这).*咋拍/],
  },
  {
    id: 'cost-luru',
    patterns: [/录.*(成本|运费|物流费|包材)/, /重录.*成本/, /出厂价.*录/],
  },
  {
    // 弱信号: 「实时」「现在多少」太泛, 低分垫底当备选
    id: 'platform-data',
    patterns: [/实时/, /现在.*(多少|数据)/],
    perHit: 3,
  },
  // ============ 快捷工具 ============
  {
    // 三合一条目 (原 compute_margin / query_costs / list_product_prices)
    id: 'cost-query',
    patterns: [/算.*(利润|毛利)/, /利润率多少/, /查.*成本/, /查.*出厂价/],
  },
  {
    id: 'query_metric_nl',
    patterns: [/走势/, /趋势.*(查|看)/, /查.*(gmv|转化率)/i],
  },
  {
    id: 'generate_business_analysis',
    patterns: [/经营分析/, /综合分析/],
  },
  {
    id: 'query_monthly_spend',
    patterns: [/烧了多少/, /本月.*成本.*omni/i],
  },
  {
    // 诊断官 (系统改进提议); 句含「包」类词时绝不出现 (路由硬规则)
    id: 'diagnose',
    patterns: [/本周改进/, /反馈.*模式/],
  },
  {
    id: 'ingest_platform_metrics',
    patterns: [/落库/, /入库.*指标/],
  },
]

/** 自由文本主输入的 key 集 (命中其一 → 整句原话填进去) */
const FREE_TEXT_KEYS = ['query', 'question', 'candidate', 'audience_desc', 'desc']

/** 给某 skill 算 prefill: SKU 提取填第一个 sku 输入; 自由文本主输入填整句 */
function buildPrefill(skill: SkillDef, text: string): Record<string, string> {
  const prefill: Record<string, string> = {}
  const sku = extractSkuId(text)
  if (sku) {
    // sku 型输入优先; 没有就退而填 key 恰为 'sku' 的 text 输入 (cost-query 三合一条目)
    const skuInput = skill.inputs.find((i) => i.type === 'sku')
      || skill.inputs.find((i) => i.key === 'sku')
    if (skuInput) prefill[skuInput.key] = sku
  }
  for (const key of FREE_TEXT_KEYS) {
    const inp = skill.inputs.find((i) => i.key === key)
    if (inp) {
      prefill[key] = text.trim()
      break
    }
  }
  return prefill
}

/**
 * 确定性关键词匹配: 老板原话 → 按 score 降序最多 3 个候选。
 * 过滤门: '/' 开头 (slash 直发) / trim 后 < 6 字 (短指令放行) / 纯响应词 → 返 []。
 */
export function matchSkills(text: string): SkillMatch[] {
  const t = (text || '').trim()
  if (!t || t.startsWith('/')) return []
  if (t.length < 6) return []
  if (RESPONSE_WORDS.has(t.toLowerCase())) return []

  // 路由硬规则的两个全句信号
  const packHit = /人群包|候选包|提纯|适不适合投?|圈的人/.test(t) || BARE_PACK_RE.test(t)
  const diagnosisContext = /诊断|提纯|适不适合/.test(t)

  const matches: SkillMatch[] = []
  for (const rule of RULES) {
    // 硬规则 1: 句含「包」类词 → diagnose (诊断官) 绝不出现
    if (rule.id === 'diagnose' && packHit) continue
    // 硬规则 2: 句含「诊断|提纯|适不适合」→ crowd-sop 让位给 audience-pack-diagnosis
    if (rule.id === 'crowd-sop' && diagnosisContext) continue

    let hits = 0
    for (const p of rule.patterns) {
      if (p.test(t)) hits++
    }
    if (hits === 0) continue

    const skill = SKILL_REGISTRY.find((s) => s.id === rule.id)
    if (!skill) continue

    let score = hits * (rule.perHit ?? 10)
    // 硬规则 3: 「包」类词命中 → audience-pack-diagnosis 必须第一候选
    if (rule.id === 'audience-pack-diagnosis' && packHit) score += 100

    matches.push({ skill, score, prefill: buildPrefill(skill, t) })
  }

  matches.sort((a, b) => b.score - a.score)
  return matches.slice(0, 3)
}
