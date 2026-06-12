// 81 个 MCP 工具的中文名 + 业务域映射（老板审定稿）。
// 新工具上线没映射时：中文名回退 docstring 首句、域回退 '其他'——记得来补一行。
// hidden=true：从菜单（列表+搜索）下架，但 KE 仍保留可调（skill 内部/对话路由不受影响）。
export interface ToolMeta { zh: string; domain: string; hidden?: boolean }

export const DOMAIN_ORDER = [
  '📦 卖点与内容', '👥 人群', '🎬 出片', '💰 成本与利润', '📊 数据分析',
  '🔍 竞品调研', '🏪 店铺与SKU', '🔗 链路与投后', '📚 知识库', '🧩 我的 SOP', '⚙️ 系统与进化', '其他',
] as const

export const TOOL_META: Record<string, ToolMeta> = {
  // 📦 卖点与内容
  generate_selling_points_matrix: { zh: '卖点矩阵（step 2）', domain: '📦 卖点与内容' },
  // 旧链无血缘，老板 2026-06-12 下架出菜单，KE 保留供 skill 内部用
  generate_brief: { zh: '内容 Brief（旧链）', domain: '📦 卖点与内容', hidden: true },
  gather_brief_context: { zh: 'Brief 的 KB 上下文', domain: '📦 卖点与内容' },
  generate_creative_pack: { zh: '创意素材 6 类（step 5）', domain: '📦 卖点与内容' },
  generate_keyword_pack: { zh: '关键词包 500 词', domain: '📦 卖点与内容' },
  query_template_chunks: { zh: '查素材模板', domain: '📦 卖点与内容' },
  // 👥 人群
  generate_audience_match: { zh: '人群匹配（step 3）', domain: '👥 人群' },
  generate_audience_pack: { zh: '圈包 SOP（step 4）', domain: '👥 人群' },
  generate_audience_portrait: { zh: '人群画像（step 3.5）', domain: '👥 人群' },
  generate_director_brief: { zh: '编导 Brief（step 3.6）', domain: '👥 人群' },
  diagnose_audience_pack: { zh: '人群包投前诊断', domain: '👥 人群' },
  query_yuntu_taxonomy: { zh: '云图标签体系查询', domain: '👥 人群' },
  fetch_yuntu_5a: { zh: '云图 5A 人群资产', domain: '👥 人群' },
  // 🎬 出片
  // 旧链无血缘，老板 2026-06-12 下架出菜单，KE 保留供 skill 内部用
  generate_image: { zh: '出图（临时·无血缘）', domain: '🎬 出片', hidden: true },
  // 旧链无血缘，老板 2026-06-12 下架出菜单，KE 保留供 skill 内部用
  generate_video: { zh: '出视频（临时·无血缘）', domain: '🎬 出片', hidden: true },
  generate_image_compare: { zh: '多模型出图对比', domain: '🎬 出片' },
  generate_storyboard_images: { zh: '分镜图（step 6）', domain: '🎬 出片' },
  generate_character_sheets: { zh: '角色定妆照（step 6.5）', domain: '🎬 出片' },
  generate_video_segments: { zh: '视频段（step 7）', domain: '🎬 出片' },
  realman_create_avatar: { zh: '真人数字人形象', domain: '🎬 出片' },
  realman_generate_portrait_video: { zh: '真人口播视频', domain: '🎬 出片' },
  generate_video_anchor: { zh: '角色锚点（t2v）', domain: '🎬 出片' },
  reverse_storyboard_video: { zh: '视频反推故事板提示词', domain: '🎬 出片' },
  dy_publish_creative: { zh: '发抖音创意', domain: '🎬 出片' },
  // 💰 成本与利润
  query_costs: { zh: '查成本明细', domain: '💰 成本与利润' },
  compute_margin: { zh: '算利润', domain: '💰 成本与利润' },
  list_product_prices: { zh: '查工厂出厂价', domain: '💰 成本与利润' },
  list_channel_fees: { zh: '查渠道扣点', domain: '💰 成本与利润' },
  record_cost: { zh: '录成本（需审批）', domain: '💰 成本与利润' },
  disable_cost_item: { zh: '停用成本项（需审批）', domain: '💰 成本与利润' },
  query_monthly_spend: { zh: 'omni 月度成本', domain: '💰 成本与利润' },
  // 📊 数据分析
  generate_business_analysis: { zh: '综合经营分析', domain: '📊 数据分析' },
  query_metric_nl: { zh: '口语问数', domain: '📊 数据分析' },
  query_metric_trend: { zh: '指标趋势序列', domain: '📊 数据分析' },
  explain_anomaly: { zh: '解释指标异动', domain: '📊 数据分析' },
  diagnose: { zh: '诊断官·改进提议', domain: '📊 数据分析' },
  list_proposals: { zh: '看待办提议', domain: '📊 数据分析' },
  resolve_proposal: { zh: '处理提议', domain: '📊 数据分析' },
  ingest_platform_metrics: { zh: '指标全量落库一次', domain: '📊 数据分析' },
  // 🔍 竞品调研
  competitor_search: { zh: '淘宝搜竞品榜单', domain: '🔍 竞品调研' },
  competitor_decompose: { zh: '拆竞品主图/详情页', domain: '🔍 竞品调研' },
  reverse_audience_analysis: { zh: '竞品人群逆向分析', domain: '🔍 竞品调研' },
  // 🏪 店铺与SKU
  list_skus: { zh: '查 SKU 列表', domain: '🏪 店铺与SKU' },
  get_sku: { zh: '查 SKU 详情', domain: '🏪 店铺与SKU' },
  fetch_compass_store_daily: { zh: '罗盘·店铺日数据', domain: '🏪 店铺与SKU' },
  fetch_compass_sku_detail: { zh: '罗盘·SKU 详情', domain: '🏪 店铺与SKU' },
  fetch_compass_search_traffic: { zh: '罗盘·搜索流量', domain: '🏪 店铺与SKU' },
  fetch_yuntu_brand_mind: { zh: '云图·品牌心智', domain: '🏪 店铺与SKU' },
  platform_fetch: { zh: '实时取数（单端点）', domain: '🏪 店铺与SKU' },
  platform_batch_fetch: { zh: '实时取数（多端点）', domain: '🏪 店铺与SKU' },
  platform_list_endpoints: { zh: '取数端点目录', domain: '🏪 店铺与SKU' },
  platform_auth_status: { zh: '三平台登录状态', domain: '🏪 店铺与SKU' },
  // 🔗 链路与投后
  pipeline_list_matrix_runs: { zh: '列卖点矩阵版本', domain: '🔗 链路与投后' },
  pipeline_get_matrix_run: { zh: '看某版卖点矩阵', domain: '🔗 链路与投后' },
  pipeline_list_audience_runs: { zh: '列人群匹配版本', domain: '🔗 链路与投后' },
  pipeline_get_audience_run: { zh: '看某次人群匹配', domain: '🔗 链路与投后' },
  pipeline_list_audience_records: { zh: '列人群卡片', domain: '🔗 链路与投后' },
  pipeline_get_audience_record: { zh: '看某张人群卡片', domain: '🔗 链路与投后' },
  pipeline_list_audience_portraits: { zh: '列人群画像版本', domain: '🔗 链路与投后' },
  pipeline_get_audience_portrait: { zh: '看某版人群画像', domain: '🔗 链路与投后' },
  pipeline_adopt: { zh: '采纳（挂下游）', domain: '🔗 链路与投后' },
  record_ad_metrics: { zh: '回传投放数据', domain: '🔗 链路与投后' },
  pipeline_get_asset_lineage: { zh: '素材反查全链路', domain: '🔗 链路与投后' },
  pipeline_list_asset_performance: { zh: '素材带货榜', domain: '🔗 链路与投后' },
  list_briefs: { zh: '历史 Brief 列表', domain: '🔗 链路与投后' },
  // 🧩 我的 SOP（自建 SOP 的底层 plumbing —— UI 由「🧩 我的 SOP」域承担：
  // 列表/归档面板里点，保存由对话里 AI 拟稿后落库；不进单步菜单防双入口）
  sop_list_custom: { zh: '列自建 SOP', domain: '🧩 我的 SOP', hidden: true },
  sop_save_custom: { zh: '存自建 SOP', domain: '🧩 我的 SOP', hidden: true },
  sop_archive_custom: { zh: '归档自建 SOP', domain: '🧩 我的 SOP', hidden: true },
  // 📚 知识库
  search_kb: { zh: '搜知识库', domain: '📚 知识库' },
  list_kbs: { zh: '知识库列表', domain: '📚 知识库' },
  kb_upload_doc: { zh: '传文档进知识库', domain: '📚 知识库' },
  kb_set_role: { zh: '设知识库角色', domain: '📚 知识库' },
  parse_long_doc_with_gemini: { zh: '长文档解析', domain: '📚 知识库' },
  summarize_text: { zh: '文本摘要', domain: '📚 知识库' },
  // ⚙️ 系统与进化
  rate_tool_call: { zh: '评工具调用', domain: '⚙️ 系统与进化' },
  rate_message: { zh: '评消息', domain: '⚙️ 系统与进化' },
  agent_self_review: { zh: '周自检报告', domain: '⚙️ 系统与进化' },
  codify_pattern_to_skill: { zh: '沉淀模式成技能', domain: '⚙️ 系统与进化' },
  refresh_project_context: { zh: '刷新业务底色', domain: '⚙️ 系统与进化' },
  log_client_event: { zh: '记客户端事件', domain: '⚙️ 系统与进化' },
  report_bug: { zh: '报 Bug', domain: '⚙️ 系统与进化' },
  list_bugs: { zh: '看 Bug 列表', domain: '⚙️ 系统与进化' },
  update_bug: { zh: '更新 Bug 状态', domain: '⚙️ 系统与进化' },
  save_decision: { zh: '存决策记录', domain: '⚙️ 系统与进化' },
  schedule_observation: { zh: '排观察任务', domain: '⚙️ 系统与进化' },
  send_wecom_message: { zh: '发企业微信', domain: '⚙️ 系统与进化' },
}
