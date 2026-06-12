// 技能注册表 (交互便捷性 Track 第 1 棒; 流内化改造后由 SkillSuggestCard 消费)
// 纯数据 + 组 prompt 逻辑, 不碰 IPC / 组件状态. SkillSuggestCard 读这里渲染候选列表/
// 全菜单 + 参数表单, skill-matcher 按关键词出候选; buildPrompt(values) 生成最终 prompt 经 ChatLayout.universalSend
// 原文走 stdin 直达 claude CLI (cwd=E:\agent\omni, /<skill-name> 前缀强制触发
// .claude/skills 下对应业务 skill; 快捷工具项不带斜杠, 一句话话术让 claude 调对应 tool).

export interface SkillInputDef {
  key: string
  label: string
  type: 'text' | 'sku' | 'select' | 'number' | 'textarea'
  required: boolean
  placeholder?: string
  options?: { value: string; label: string }[]
  help?: string
}

export interface SkillDef {
  id: string
  kind: 'skill' | 'tool'
  group: string
  /** 业务域 (技能与工具中心左栏分组, 见 SKILL_DOMAINS; 「全部工具」是面板特殊组不在此) */
  domain?: string
  name: string
  desc: string
  triggers: string[]
  inputs: SkillInputDef[]
  buildPrompt: (v: Record<string, string>) => string
  costWarning?: string
  stepNote?: string
  /** 这个 skill 编排串的 MCP tool 名 (透明化: SkillSuggestCard 渲 chips, 点开技能与工具中心定位) */
  tools?: string[]
}

/** 分组渲染顺序 (左列从上往下) */
export const SKILL_GROUPS = ['业务技能', '快捷工具'] as const

/** 业务域分组渲染顺序 (技能与工具中心左栏; 「🧰 全部工具」catalog 组固定排最后) */
export const SKILL_DOMAINS = [
  { id: '卖点与内容', emoji: '📦' },
  { id: '人群', emoji: '👥' },
  { id: '出片', emoji: '🎬' },
  { id: '成本与利润', emoji: '💰' },
  { id: '数据分析', emoji: '📊' },
  { id: '竞品调研', emoji: '🔍' },
  { id: '店铺', emoji: '🏪' },
] as const

/** 取参数并 trim (缺省返回空串, buildPrompt 里统一用) */
const t = (v: Record<string, string>, key: string): string => (v[key] || '').trim()

export const SKILL_REGISTRY: SkillDef[] = [
  // ============ 业务技能 (11 个, id = .claude/skills 目录名, prompt 以 /<id> 开头) ============
  {
    id: 'selling-point-finder',
    kind: 'skill',
    group: '业务技能',
    domain: '卖点与内容',
    name: '找卖点',
    desc: '挖一个 SKU 的三类卖点（功能/情绪/场景），带来源',
    triggers: ['找卖点', '卖点', '产品力', '差异化', '有啥好讲的'],
    tools: ['list_skus', 'get_sku', 'query_template_chunks', 'search_kb'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: true },
    ],
    buildPrompt: (v) => `/selling-point-finder 找 ${t(v, 'sku')} 的卖点`,
  },
  {
    id: 'script-writer',
    kind: 'skill',
    group: '业务技能',
    domain: '卖点与内容',
    name: '写脚本',
    desc: '给 SKU 写视频脚本/直播话术/图文文案（只出脚本不出片，要成片走「出片全链路」）',
    triggers: ['写脚本', '直播话术', '文案', '图文', '种草脚本'],
    tools: ['list_skus', 'get_sku', 'search_kb', 'query_template_chunks', 'generate_brief'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: true },
      {
        key: 'form', label: '形式', type: 'select', required: true,
        options: [
          { value: '视频脚本', label: '视频脚本' },
          { value: '直播话术', label: '直播话术' },
          { value: '图文', label: '图文' },
          { value: '详情页文案', label: '详情页文案' },
        ],
      },
      { key: 'audience', label: '面向人群', type: 'text', required: false, placeholder: '选填，例：一线城市健康妈妈' },
      { key: 'extra', label: '额外要求', type: 'textarea', required: false, placeholder: '选填，例：主推无添加，别提价格' },
    ],
    buildPrompt: (v) => {
      let p = `/script-writer 给 ${t(v, 'sku')} 写一个${t(v, 'form')}`
      if (t(v, 'audience')) p += `，面向${t(v, 'audience')}`
      if (t(v, 'extra')) p += `，要求：${t(v, 'extra')}`
      return p
    },
  },
  {
    id: 'product-analysis',
    kind: 'skill',
    group: '业务技能',
    domain: '店铺',
    name: '分析 SKU 健康度',
    desc: '单 SKU 体检：成本/利润/数据/历史决策 + 3 条建议（看全店大盘走「今日店铺脉搏」）',
    triggers: ['分析', '健康度', '卖得咋样', '还能推不', '体检'],
    tools: ['list_skus', 'get_sku', 'query_costs', 'compute_margin', 'fetch_compass_sku_detail', 'search_kb'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: true },
    ],
    buildPrompt: (v) => `/product-analysis 分析 ${t(v, 'sku')} 的健康度`,
  },
  {
    id: 'daily-store-pulse',
    kind: 'skill',
    group: '业务技能',
    domain: '店铺',
    name: '今日店铺脉搏',
    desc: '全店当日大盘日报 + 异动判断（单 SKU 体检走「分析 SKU 健康度」）',
    triggers: ['今日大盘', '店铺脉搏', '店铺咋样', '日报'],
    tools: ['fetch_compass_store_daily', 'fetch_yuntu_brand_mind', 'search_kb'],
    inputs: [
      {
        key: 'range', label: '时间范围', type: 'select', required: false,
        options: [
          { value: '今天', label: '今天' },
          { value: '昨天', label: '昨天' },
          { value: '近3天', label: '近 3 天' },
          { value: '近7天', label: '近 7 天' },
        ],
      },
    ],
    buildPrompt: (v) => `/daily-store-pulse 看一下${t(v, 'range') || '今天'}的店铺大盘`,
  },
  {
    id: 'audience-pack-diagnosis',
    kind: 'skill',
    group: '业务技能',
    domain: '人群',
    name: '诊断人群包',
    desc: '候选包 vs 行业 A4 比对，出投前诊断卡+提纯施工单（评估已有包用这个；从 0 圈新包走「圈人群策略」）',
    triggers: ['诊断人群包', '适不适合投', '提纯', '候选包', '帮我看看这个包'],
    tools: ['diagnose_audience_pack'],
    inputs: [
      {
        key: 'candidate', label: '候选包', type: 'text', required: true,
        placeholder: '内置 diyu_xunwei / CSV 文件名',
        help: '巨量云图导出的画像 CSV 文件名，或内置包名（diyu_xunwei / baseline_a4）',
      },
      {
        key: 'purify', label: '提纯施工单', type: 'select', required: false,
        options: [
          { value: 'yes', label: '要（出优先级阶梯施工单）' },
          { value: 'no', label: '不要（只出诊断卡）' },
        ],
      },
      {
        key: 'polish', label: '叙事版本', type: 'select', required: false,
        options: [
          { value: 'standard', label: '标准（确定性骨架，零 token）' },
          { value: 'polish', label: '写细（KB grounding 叙事，小白可操作）' },
        ],
      },
    ],
    buildPrompt: (v) => {
      let p = `/audience-pack-diagnosis 诊断 ${t(v, 'candidate')} 这个人群包`
      p += t(v, 'purify') === 'no' ? '，不要提纯施工单' : '，要提纯施工单'
      if (t(v, 'polish') === 'polish') p += '，写细点（polish 出 KB 叙事版）'
      return p
    },
  },
  {
    id: 'crowd-sop',
    kind: 'skill',
    group: '业务技能',
    domain: '人群',
    name: '圈人群策略',
    desc: '从 0 出一份可抄进巨量后台的圈人策略（已有包要「诊断」走上面「诊断人群包」）',
    triggers: ['圈人群', '圈包', '受众咋定', '圈人策略'],
    tools: ['get_sku', 'search_kb', 'query_template_chunks'],
    inputs: [
      { key: 'audience_desc', label: '人群描述', type: 'text', required: true, placeholder: '例：爱做日料的一线城市年轻家庭' },
      { key: 'sku', label: 'SKU', type: 'sku', required: false, help: '选填，挂上 SKU 策略会贴它的卖点' },
    ],
    buildPrompt: (v) => {
      let p = `/crowd-sop 圈一个${t(v, 'audience_desc')}的人群包`
      if (t(v, 'sku')) p += `，SKU 是 ${t(v, 'sku')}`
      return p
    },
  },
  {
    id: 'competitor-product-research',
    kind: 'skill',
    group: '业务技能',
    domain: '竞品调研',
    name: '淘宝竞品调研',
    desc: '搜词出榜单（价格/月销/主图），挑中再深拆 5 维度（卖点/构图/配色/设计/内容）',
    triggers: ['竞品', '对标', '调研淘宝', '扒一下'],
    tools: ['competitor_search', 'competitor_decompose'],
    inputs: [
      { key: 'query', label: '搜索词', type: 'text', required: true, placeholder: '例：有机酱油' },
    ],
    costWarning: '深拆一个商品烧一次多模态 token，榜单出来后挑着拆',
    buildPrompt: (v) => `/competitor-product-research 调研淘宝竞品：${t(v, 'query')}`,
  },
  {
    id: 'video-reverse',
    kind: 'skill',
    group: '业务技能',
    domain: '出片',
    name: '反推视频',
    desc: '视频→可直接喂回 AI 出片的故事板 prompt 包（image / video i2v / video t2v 三类）',
    triggers: ['反推视频', '拆解视频', '咋拍的', '反推故事板'],
    tools: ['reverse_storyboard_video'],
    inputs: [
      { key: 'video_path', label: '视频路径', type: 'text', required: true, placeholder: '桌面文件绝对路径' },
      {
        key: 'target_kind', label: '目标方向', type: 'select', required: false,
        options: [
          { value: '不限', label: '不限' },
          { value: '种草', label: '种草' },
          { value: '收割', label: '收割' },
          { value: '软广', label: '软广' },
        ],
      },
    ],
    costWarning: '多模态解析，按视频长度烧 token',
    buildPrompt: (v) => {
      let p = `/video-reverse 反推这个视频：${t(v, 'video_path')}`
      const kind = t(v, 'target_kind')
      if (kind && kind !== '不限') p += `，目标产出${kind}方向`
      return p
    },
  },
  {
    id: 'sku-pipeline',
    kind: 'skill',
    group: '业务技能',
    domain: '出片',
    name: '出片全链路',
    desc: '成本→利润→brief→3 分镜图→3 段视频完整编排，每步停下等你确认（只要脚本走「写脚本」）',
    triggers: ['全链路', '出片', '跑通', '完整流程'],
    tools: ['get_sku', 'query_costs', 'compute_margin', 'gather_brief_context', 'generate_brief', 'generate_image', 'generate_video', 'save_decision'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: true },
    ],
    costWarning: '⚠ 烧钱链路：视频步约 30 元/次，确认要成片再跑',
    stepNote: '5 步编排每步停下等你点头，不会一气呵成烧完',
    buildPrompt: (v) => `/sku-pipeline 给 ${t(v, 'sku')} 跑出片全链路，每步停下等我确认`,
  },
  {
    id: 'cost-luru',
    kind: 'skill',
    group: '业务技能',
    domain: '成本与利润',
    name: '录成本',
    desc: '单笔录入或按工厂出厂价桥接，写库走审批 Gate',
    triggers: ['录成本', '加成本', '录入物流费', '出厂价重录'],
    tools: ['record_cost', 'disable_cost_item', 'list_product_prices', 'query_costs', 'get_sku', 'compute_margin'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: false, help: '选填，话里已带 SKU 可不选' },
      { key: 'desc', label: '怎么录', type: 'textarea', required: true, placeholder: '例：录物流费 5 块 / 用工厂出厂价重录' },
    ],
    buildPrompt: (v) => `/cost-luru ${t(v, 'sku') ? `${t(v, 'sku')} ` : ''}${t(v, 'desc')}`,
  },
  {
    id: 'platform-data',
    kind: 'skill',
    group: '业务技能',
    domain: '店铺',
    name: '实时取数',
    desc: '此刻平台真值（5A/GMV/库存/排名…），只取数不分析（问已落库历史走「问个数」）',
    triggers: ['实时数据', '取数', '现在多少', '5A', '库存'],
    tools: ['platform_auth_status', 'platform_list_endpoints', 'platform_fetch', 'platform_batch_fetch'],
    inputs: [
      { key: 'question', label: '要取什么', type: 'text', required: true, placeholder: '例：现在店铺 5A 人群各多少' },
    ],
    buildPrompt: (v) => `/platform-data ${t(v, 'question')}`,
  },

  // ============ 快捷工具 (8 个直调 tool, 不带斜杠, 一句话话术让 claude 调对应 tool) ============
  {
    id: 'query_metric_nl',
    kind: 'tool',
    group: '快捷工具',
    domain: '数据分析',
    name: '问个数',
    desc: '口语问已落库指标（29 个），返序列+简述，确定性不归因',
    triggers: ['问数', 'gmv 多少', '转化率', '走势'],
    inputs: [
      { key: 'question', label: '问题', type: 'text', required: true, placeholder: '例：最近 7 天 gmv 走势' },
    ],
    buildPrompt: (v) => `帮我查：${t(v, 'question')}`,
  },
  {
    id: 'generate_business_analysis',
    kind: 'tool',
    group: '快捷工具',
    domain: '数据分析',
    name: '经营分析',
    desc: '近 28 天指标 + 同行 + 异动的综合经营分析（R-14 分层叙事版）',
    triggers: ['经营分析', '综合分析', '这个月咋样', '投放选品'],
    inputs: [
      {
        key: 'face', label: '哪一面', type: 'select', required: true,
        options: [
          { value: 'owner', label: '老板面 = 经营诊断' },
          { value: 'operator', label: '操盘手面 = 投放选品' },
        ],
      },
    ],
    buildPrompt: (v) => `出一份综合经营分析（face=${t(v, 'face')}，要叙事版 polish）`,
  },
  {
    id: 'generate_audience_portrait',
    kind: 'tool',
    group: '快捷工具',
    domain: '人群',
    name: '人群画像（生活状态）',
    desc: 'step 3.5：对选中人群出生活状态画像+卖点重构+情绪触点（每句带 [KB:]/🧠/⚠️ 可信度标记，防臆想）',
    triggers: ['人群画像', '生活状态', '深挖人群', '画像'],
    tools: ['generate_audience_portrait'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: true },
      { key: 'audience', label: '人群名', type: 'text', required: false, placeholder: '选填，不填则用该 SKU 最近选中/采纳的人群' },
      { key: 'extra', label: '额外要求', type: 'textarea', required: false, placeholder: '选填，例：重点写她周末的状态' },
    ],
    buildPrompt: (v) => {
      let p = `给 ${t(v, 'sku')} `
      p += t(v, 'audience') ? `的人群「${t(v, 'audience')}」` : '最近选中的人群'
      p += '出生活状态画像（generate_audience_portrait）'
      if (t(v, 'extra')) p += `，要求：${t(v, 'extra')}`
      return p
    },
    stepNote: '约 2 分钟（四路 KB 召回 + pro 模型）；没跑过 step 3 人群匹配会提示先跑',
  },
  {
    id: 'generate_director_brief',
    kind: 'tool',
    group: '快捷工具',
    domain: '人群',
    name: '编导 Brief（含 AI 出片提示词）',
    desc: 'step 3.6：基于画像出「今天拍什么」编导备忘录 + 算法信号三向量 + 一大段 Seedance 中文出片提示词',
    triggers: ['编导', 'brief', '拍摄备忘', '出片提示词', '拍什么'],
    tools: ['generate_director_brief'],
    inputs: [
      { key: 'sku', label: 'SKU', type: 'sku', required: true },
      { key: 'idea', label: '想拍的事', type: 'text', required: false, placeholder: '选填，例：闺女给妈寄酱油（不填 AI 从画像场景库自选）' },
      {
        key: 'model', label: '出片模型', type: 'select', required: false,
        options: [
          { value: 'seedance', label: 'Seedance 2.0（默认·中文整段）' },
          { value: 'veo', label: 'Google Veo（英文）' },
          { value: 'jimeng', label: '即梦' },
          { value: 'generic', label: '通用' },
        ],
      },
      { key: 'extra', label: '额外要求', type: 'textarea', required: false },
    ],
    buildPrompt: (v) => {
      let p = `给 ${t(v, 'sku')} 最新的人群画像出编导 brief（generate_director_brief）`
      if (t(v, 'idea')) p += `，想拍：${t(v, 'idea')}`
      if (t(v, 'model') && t(v, 'model') !== 'seedance') p += `，出片模型用 ${t(v, 'model')}`
      if (t(v, 'extra')) p += `，要求：${t(v, 'extra')}`
      return p
    },
    stepNote: '约 1-3 分钟；没有画像会先提示跑 3.5',
  },
  {
    // 三合一 (技能与工具中心整合, 2026-06-12): 原 compute_margin / query_costs /
    // list_product_prices 三个独立条目按「查什么」select 合并, 减菜单噪音
    id: 'cost-query',
    kind: 'tool',
    group: '快捷工具',
    domain: '成本与利润',
    name: '成本利润查询',
    desc: '查 SKU 成本明细 / 算单笔利润 / 查工厂出厂价——三个查询一个入口（录成本走「录成本」技能）',
    triggers: ['查成本', '算利润', '出厂价', '赚多少'],
    tools: ['query_costs', 'compute_margin', 'list_product_prices'],
    inputs: [
      {
        key: 'action', label: '查什么', type: 'select', required: true,
        options: [
          { value: 'costs', label: '查成本明细（query_costs）' },
          { value: 'margin', label: '算利润（compute_margin）' },
          { value: 'price', label: '查工厂出厂价（list_product_prices）' },
        ],
      },
      { key: 'sku', label: 'SKU / 关键词', type: 'text', required: true, placeholder: '查出厂价时填产品关键词（如：米糀辣酱油）' },
      { key: 'extra', label: '补充', type: 'text', required: false, placeholder: '选填：渠道（算利润时，默认抖音）/ 数量等' },
    ],
    buildPrompt: (v) => {
      const a = t(v, 'action')
      if (a === 'margin') return `算 ${t(v, 'sku')} 的利润${t(v, 'extra') ? `（${t(v, 'extra')}）` : ''}`
      if (a === 'price') return `查工厂出厂价：${t(v, 'sku')}${t(v, 'extra') ? ` ${t(v, 'extra')}` : ''}`
      return `查 ${t(v, 'sku')} 的成本明细${t(v, 'extra') ? `（${t(v, 'extra')}）` : ''}`
    },
  },
  {
    id: 'ingest_platform_metrics',
    kind: 'tool',
    group: '快捷工具',
    domain: '店铺',
    name: '落库一次',
    desc: '实时取 10 端点 → 29 抽取器 + 同行标杆 → upsert 指标库（先查 cookies 有效性）',
    triggers: ['落库', '入库', '刷新指标库'],
    inputs: [],
    buildPrompt: () => '先 platform_auth_status 检查三平台 cookies，有效就 ingest_platform_metrics 落库一次，把结果摘要给我',
  },
  {
    id: 'query_monthly_spend',
    kind: 'tool',
    group: '快捷工具',
    domain: '数据分析',
    name: '本月烧了多少',
    desc: 'omni 自身月度运行成本 + 软上限超额检测',
    triggers: ['烧了多少', '月度成本', '超预算'],
    inputs: [],
    buildPrompt: () => '用 query_monthly_spend 看这个月 omni 烧了多少，超没超软上限',
  },
  {
    id: 'diagnose',
    kind: 'tool',
    group: '快捷工具',
    domain: '数据分析',
    name: '改进提议',
    desc: '诊断官（系统改进提议）——诊断人群包用上面「诊断人群包」',
    triggers: ['改进建议', '反馈模式', '趋势异动', '诊断官'],
    inputs: [
      {
        key: 'mode', label: '诊断面', type: 'select', required: true,
        options: [
          { value: 'content', label: 'content = 反馈聚类' },
          { value: 'analysis', label: 'analysis = 趋势异动' },
        ],
      },
    ],
    buildPrompt: (v) => `用 diagnose(mode='${t(v, 'mode')}') 出改进提议，给我摘要和待办清单`,
  },
]
