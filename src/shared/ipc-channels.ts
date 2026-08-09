// src/shared/ipc-channels.ts
export const IPC_LIST_SESSIONS = 'sessions:list'
export const IPC_CREATE_SESSION = 'sessions:create'
export const IPC_GET_SESSION = 'sessions:get'
export const IPC_DELETE_SESSION = 'sessions:delete'
export const IPC_UPDATE_SESSION = 'sessions:update'
export const IPC_OPEN_SESSION = 'sessions:open'
export const IPC_SEND_PROMPT = 'chat:send_prompt'
export const IPC_CANCEL = 'chat:cancel'
export const IPC_DECIDE_GATE = 'chat:decide_gate'
export const IPC_UPLOAD_FILE = 'chat:upload_file'
export const IPC_TRANSCRIBE_AUDIO = 'chat:transcribe_audio'
export const IPC_GET_SETTINGS = 'settings:get'
export const IPC_UPDATE_SETTINGS = 'settings:update'
export const IPC_DETECT_CLAUDE = 'system:detect_claude'
export const IPC_PICK_DIRECTORY = 'system:pick_directory'
export const IPC_OMNI_START = 'omni:start'
export const IPC_OMNI_STOP = 'omni:stop'
export const IPC_OMNI_STATUS = 'omni:status'
export const IPC_PUSH_EVENT = 'renderer:push'
export const IPC_DESKTOP_CAPABILITIES = 'desktop:capabilities'
// === BrowserView 整合 切片 1: tab 操作 ===
export const IPC_TAB_CREATE = 'tab:create'
export const IPC_TAB_CLOSE = 'tab:close'
export const IPC_TAB_SWITCH = 'tab:switch'
export const IPC_TAB_LIST = 'tab:list'
export const IPC_TAB_SET_PATH = 'tab:set_path'
export const IPC_TAB_SET_BOUNDS = 'tab:set_bounds'
// === 反馈飞轮 (2026-05-28 phase A) ===
// 老板 hover 消息点 👍 👎 → 转发到 KE REST → 落 mcp.message_ratings / mcp.tool_call_ratings
// 攒一段时间够多了一键 codify 进 system prompt 让 AI 越用越准
export const IPC_RATE_MESSAGE = 'rate-message'
export const IPC_RATE_TOOL_CALL = 'rate-tool-call'
// === Bug 记忆库 (2026-05-28 phase A+) ===
// 老板痛点: bug 修了第二次还要修. 加 🐛 报 bug 按钮 + Bug 库 UI + 启动期
// inject 未修 bug 列表给 Claude (--append-system-prompt) 让它主动避坑.
export const IPC_REPORT_BUG = 'report-bug'
export const IPC_LIST_BUGS = 'list-bugs'
export const IPC_UPDATE_BUG = 'update-bug'

// === 原生分析界面 MVP (蓝图 §6 看见+决策, 2026-06-02) ===
// 桌面 renderer 自研 BI (覆盖 R-8): 全局健康趋势 / 异动卡片 / 平台→品类→sku
// 下钻 / 诊断官改进建议收件箱. 取数链路: renderer → IPC → pg-client 直查 (只读为主),
// 部分写 (markHandled/markExpected) + resolveProposal/explainAnomaly 走 KE REST.
export const IPC_ANALYTICS_GLOBAL_HEALTH = 'analytics:globalHealth'
export const IPC_ANALYTICS_ANOMALIES = 'analytics:anomalies'
export const IPC_ANALYTICS_DRILLDOWN = 'analytics:drilldown'
export const IPC_ANALYTICS_PROPOSALS = 'analytics:proposals'
export const IPC_ANALYTICS_MARK_HANDLED = 'analytics:markHandled'
export const IPC_ANALYTICS_MARK_EXPECTED = 'analytics:markExpected'
export const IPC_ANALYTICS_RESOLVE_PROPOSAL = 'analytics:resolveProposal'
export const IPC_ANALYTICS_EXPLAIN_ANOMALY = 'analytics:explainAnomaly'

// === 平台登录 (2026-06-03) ===
// 桌面客户端「平台登录」面板: 列云图/罗盘/抖店三平台 cookie 状态 (✅/❌) +
// 登录按钮. 点登录 → Electron main spawn 宿主机 _login_platform.py 弹可见
// Chromium 给老板扫码 (罗盘/抖店扫完点选店铺进工作台) → 脚本自动存
// storage_state.json (bind-mount 进 scout 容器). 面板轮询 auth-status 刷新 badge.
// 登录只能从宿主进程开 (Docker 容器没显示器弹不出浏览器).
export const IPC_PLATFORM_LOGIN = 'platform:login'
export const IPC_PLATFORM_AUTH_STATUS = 'platform:authStatus'

// === 全量多模态 (2026-06-08) ===
// 内联图/视频的"下载"按钮: renderer 把 url (omni-file:// / data: / http(s)) 传给 main,
// main 弹原生保存对话框, 落盘. 三种 url 形态在 main 侧统一处理 (renderer 跨源拿不到 blob).
export const IPC_MEDIA_DOWNLOAD = 'media:download'

// === 桌面分析面 2.0 强可视化 BI (蓝图 §6, 2026-06-03) ===
// MVP 之上纯加法. 取数走 pg 直查 (analytics-queries.ts) + KE REST (AI/问数/归因).
// 全 fail-open: 查空显空态, KE 不可达返 ok:false 不崩.
export const IPC_ANALYTICS_DIMENSIONS = 'analytics:dimensions'       // 维度选项 (筛选器下拉)
export const IPC_ANALYTICS_KPI_SNAPSHOT = 'analytics:kpiSnapshot'    // 单值卡 (值+同环比+同行分位)
export const IPC_ANALYTICS_METRIC_SERIES = 'analytics:metricSeries'  // 趋势线 (带同环比/同行基准)
export const IPC_ANALYTICS_DRILLDOWN_DEEP = 'analytics:drilldownDeep'// 深度下钻 (一层一层)
export const IPC_ANALYTICS_FUNNEL = 'analytics:funnel'              // 漏斗 (曝光→点击→转化→支付)
export const IPC_ANALYTICS_RANK = 'analytics:rank'                  // 排行榜 (商品榜/货品结构)
export const IPC_ANALYTICS_FIVE_A = 'analytics:fiveA'               // 5A 人群分层 + 行业对标
export const IPC_ANALYTICS_ASSET_PERF = 'analytics:assetPerf'       // 投后表现 (哪套内容真带货)
export const IPC_ANALYTICS_AI_ANALYSIS = 'analytics:aiAnalysis'     // AI 综合经营分析 (KE REST)
export const IPC_ANALYTICS_NL_QUERY = 'analytics:nlQuery'           // 自然语言问数 (KE REST)
export const IPC_ANALYTICS_DIM = 'analytics:dim'                    // 通用维表读取 (BI 2.0 14 张维表白名单)
export const IPC_ANALYTICS_CONTENT_PRODUCTION = 'analytics:contentProduction'  // 内容效果/出片产能 (读 pipeline schema)

// === 工具全集面板 (2026-06-12) ===
// 78 个 MCP tool 目录 (KE /api/v1/mcp/catalog/tools) + 按名执行 (catalog/exec).
// 桌面「🧰 工具全集」面板: 自动表单 + 执行 + 结果 + ToolFeedback 点评.
export const IPC_TOOL_CATALOG = 'tool-catalog'
export const IPC_TOOL_EXEC = 'tool-exec'

// === 工具模型配置面板 (2026-06-12) ===
// 每个 LLM 工具内部调用哪个 provider/model, 转发 KE catalog/tool-models REST:
// GET 全量 / PUT 覆盖单工具 / DELETE 恢复默认. 保存即热生效 (KE mtime 缓存).
export const IPC_TOOL_MODELS_GET = 'tool-models:get'
export const IPC_TOOL_MODELS_PUT = 'tool-models:put'
export const IPC_TOOL_MODELS_DELETE = 'tool-models:delete'

// === 经济账（BI 第 4 面，2026-06-11） ===
// 取数走 pg 直查 accounting schema (economics-queries.ts), 员工口径 (visibility
// public+shared 硬编码), 真实成本只走聊天 MCP tool. 全 fail-open.
export const IPC_ANALYTICS_ECON_OVERVIEW = 'analytics:econOverview'                    // 经济总览 (每 SKU 一行经济卡)
export const IPC_ANALYTICS_ECON_BARCODES = 'analytics:econBarcodes'                    // 工厂单品 (条码) 清单
export const IPC_ANALYTICS_ECON_CHANNEL_COMPARE = 'analytics:econChannelCompare'       // 渠道对比 (tmall/jd + 抖音参考)
export const IPC_ANALYTICS_ECON_COMPOSITION = 'analytics:econComposition'              // 成本构成 (渠道 components / 抖音 cost_items)
export const IPC_ANALYTICS_ECON_LOGISTICS_QUOTE = 'analytics:econLogisticsQuote'       // 物流报价测算 (重量+目的省→档位价)
export const IPC_ANALYTICS_ECON_LOGISTICS_PROVINCES = 'analytics:econLogisticsProvinces' // 物流目的省清单 (UI 下拉)
export const IPC_ANALYTICS_ECON_PROFIT_RANK = 'analytics:econProfitRank'               // 毛利×销售联动估算排行
export const IPC_ANALYTICS_INGEST_NOW = 'analytics:ingestNow'                          // 重爬数据: 触发 scout 实时取数→落库 (约1-3分钟)
