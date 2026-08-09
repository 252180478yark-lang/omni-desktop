// frontend/src/lib/agent-chat/types.ts

// === Claude Code stream-json 输出的 4 类 chunk ===
// 参考: https://docs.anthropic.com/en/docs/claude-code/cli-reference#headless-mode

export interface ClaudeStreamChunk {
  type:
    | 'system'           // session 启动等系统消息
    | 'assistant'        // Claude 文本/思考输出（含 tool_use）
    | 'user'             // 工具调用返回（tool_result）
    | 'result'           // 整个任务完成
  message?: {
    id: string
    type: 'message'
    role: 'assistant' | 'user'
    content: Array<
      | { type: 'text'; text: string }
      | { type: 'thinking'; thinking: string }
      | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
      | { type: 'tool_result'; tool_use_id: string; content: string | Array<{ type: string; text?: string }>; is_error?: boolean }
    >
    stop_reason?: string
    usage?: { input_tokens: number; output_tokens: number }
  }
  // result type chunk
  result?: string
  is_error?: boolean
  duration_ms?: number
  num_turns?: number
  session_id?: string
  total_cost_usd?: number
}

export type DesktopCapabilityStatus = 'available' | 'requires_host_bridge' | 'unavailable'

export interface DesktopCapabilityManifest {
  schemaVersion: 1
  protocolVersion: 'omni.desktop-host.v1'
  desktopBuildVersion: string
  renderer: {
    kind: 'shared_web' | 'legacy_desktop'
    route: '/workspace' | null
    origin: string | null
    webBuildId: string | null
    buildCompatibility: 'pending_host_handshake' | 'unverified'
  }
  legacyRenderer: {
    available: true
    enabled: boolean
    recoveryFlag: 'OMNI_DESKTOP_LEGACY_RENDERER'
  }
  security: {
    loopbackOnly: true
    rawProjectPathsExposed: false
    fullLegacyIpcExposed: boolean
    hostActionsEnabled: false
  }
  capabilities: Array<{
    id: 'desktop.tray' | 'desktop.shortcuts' | 'desktop.recovery' | 'host.provider_adapter' | 'host.local_files' | 'host.visible_auth'
    status: DesktopCapabilityStatus
    transport: 'electron_main' | 'localhost_host_bridge'
  }>
}

// === 前端渲染用的统一消息结构 ===
export interface ChatMessage {
  id: string
  session_id: string
  role: 'user' | 'assistant' | 'tool_call' | 'tool_result' | 'human_gate' | 'system' | 'run_review' | 'skill_suggest'
  // role='user' | 'assistant' 时
  text?: string
  // role='tool_call' 时
  tool_name?: string
  tool_args?: Record<string, unknown>
  tool_use_id?: string
  tool_status?: 'pending' | 'completed' | 'error'
  // role='tool_result' 时 - 多模态附件
  attachments?: ChatAttachment[]
  raw_result?: unknown
  // tool 调用失败标记 (claude stream-json tool_result.is_error). 挂在 tool_result 上;
  // mergeMessage / history-reader 据此把配对 tool_call 的 tool_status 翻成 'error' (红叉).
  is_error?: boolean
  // role='human_gate' 时
  gate_short_id?: string
  gate_summary?: string
  gate_decision?: 'pending' | 'approved' | 'rejected'
  // role='run_review' 时 (task_done 后合成的"这轮结果怎么样"卡; 只活在本次会话内存, history 重放不含)
  review_decision?: 'continue' | 'finish' | 'regen'
  // 被评分的 assistant 消息 id (rateMessage 的 message_id 用它)
  review_target_id?: string
  // role='skill_suggest' 时 (handleUserSend 命中技能关键词后合成的流内建议卡;
  // 同 run_review 易失: 只活在本次会话内存, history 重放不含)
  // 老板原话 (全菜单模式 Ctrl+J/✨ 时为 '')
  suggest_text?: string
  // 候选技能 id 列表 (skill-registry id; 空数组 = 全菜单卡)
  suggest_candidates?: string[]
  // 随原话一起拦下的附件 (执行/直发时透传给 universalSend)
  suggest_attachments?: ChatAttachment[]
  // 已决态: ran=执行了技能 / sent=直接发送原话 / dismissed=算了
  suggest_decision?: 'ran' | 'sent' | 'dismissed'
  // decision='ran' 时记录跑的是哪个技能 (置灰 chip 显示用)
  suggest_ran_skill?: string
  created_at: string
}

export interface ChatAttachment {
  type: 'image' | 'video' | 'markdown' | 'json' | 'table' | 'link'
  // image / video
  url?: string
  thumbnail_url?: string
  alt?: string
  // markdown
  markdown?: string
  // json / table
  data?: unknown
  // link
  href?: string
  label?: string
}

// === 工具内部执行步骤 (执行过程展开 · Phase B) ===
// 重工具 (diagnose_audience_pack / generate_business_analysis 等) 在返回 dict 里挂 steps[],
// 随 tool_result.raw_result 流转 (不占新 IPC); 客户端"执行过程"时间线把它按步骤渲染,
// 让老板看见"这张卡是怎么一步步推出来的"(黑盒 → 透明).
export interface ExecutionStep {
  i: number
  label: string
  detail?: string
  status?: 'ok' | 'skip' | 'warn' | 'error'
}

// === Session 状态 ===
export interface SessionState {
  id: string                  // PG mcp.agent_sessions.id
  claude_session_id: string   // Claude Code 自己的 session uuid
  title: string
  sku_id: string | null
  // 跨项目: omni-desktop session_manager.spawn() 拿来作 cwd 传给 claude.cmd
  // null 时回退到 process.env.OMNI_PROJECT_DIR || process.cwd() (W5-C 兼容)
  project_dir: string | null
  last_message_preview: string | null
  message_count: number
  status: 'active' | 'archived' | 'deleted'
  created_at: string
  updated_at: string
}

// === WebSocket 消息协议（前后端互通）===
export type WsClientMessage =
  | { kind: 'open_session'; session_id: string }
  | { kind: 'close_session'; session_id: string }
  | { kind: 'send_prompt'; session_id: string; prompt: string; attachments?: ChatAttachment[] }
  | { kind: 'cancel'; session_id: string }
  | { kind: 'human_gate_decide'; short_id: string; decision: 'approved' | 'rejected'; note?: string }

export type WsServerMessage =
  | { kind: 'session_opened'; session: SessionState; history: ChatMessage[] }
  | { kind: 'chunk'; session_id: string; message: ChatMessage }
  | { kind: 'chunk_delta'; session_id: string; message_id: string; text_delta: string }
  | { kind: 'message_completed'; session_id: string; message: ChatMessage }
  | { kind: 'task_done'; session_id: string; duration_ms: number; total_cost_usd: number; tokens: { input: number; output: number } }
  | { kind: 'error'; session_id?: string; error: string; detail?: string }
  | { kind: 'human_gate_new'; session_id: string; gate: { short_id: string; summary: string; tool_name: string } }

// === W5-C 新增：IPC 消息（替代 W5-B 的 WsClientMessage / WsServerMessage）===
// Renderer → Main (request/response via ipcMain.handle)
export interface IpcListSessionsArg {}
export interface IpcCreateSessionArg { title?: string; sku_id?: string; project_dir?: string }
export interface IpcGetSessionArg { id: string }
export interface IpcDeleteSessionArg { id: string }
export interface IpcUpdateSessionArg { id: string; title?: string; sku_id?: string; project_dir?: string }
export interface IpcOpenSessionArg { id: string }
export interface IpcSendPromptArg { session_id: string; prompt: string; attachments?: ChatAttachment[] }
export interface IpcCancelArg { session_id: string }
export interface IpcDecideGateArg { short_id: string; decision: 'approved' | 'rejected'; note?: string }
export interface IpcUploadFileArg { session_id: string; file: { name: string; type: string; data: ArrayBuffer } }
export interface IpcTranscribeAudioArg { audio: ArrayBuffer; mime: string }
export interface TranscribeResponse { ok: boolean; text?: string; error?: string }

// === 全量多模态 (2026-06-08): 内联媒体下载 ===
// url 三态 (omni-file:// 本地 / data: base64 / http(s) 远程) 统一交 main 弹保存框落盘.
export interface IpcMediaDownloadArg {
  url: string
  // 建议文件名 (renderer 从 label/alt 给; main 兜底用 url 推 + 时间戳)
  suggested_name?: string
}
export interface MediaDownloadResult {
  ok: boolean
  // 用户取消保存对话框时 canceled=true (非错误)
  canceled?: boolean
  path?: string
  error?: string
}

// === 反馈飞轮 (2026-05-28 phase A) ===
// 老板对一条 AI 消息打 👍/👎, 后端落 mcp.message_ratings
export type MessageRating = 'good' | 'bad'
export type MessageRatingCategory =
  | 'prompt_bad'
  | 'tradeoff_wrong'
  | 'factual_error'
  | 'tone_off'
  | 'wrong_tool'
  | 'incomplete'
  | 'other'

export interface IpcRateMessageArg {
  session_id: string
  message_id: string
  rating: MessageRating
  category?: MessageRatingCategory
  note?: string
  // 4096 字符截断后的消息正文 (KE 需要存原文做 codify pattern)
  message_text_snapshot?: string
  // 这条消息里关联的 tool_use_id 列表 (renderer 能收集就传, 不强求)
  tool_use_ids?: string[]
  // 'desktop' (本 Electron) / 'web' (frontend /chat) / 'remote' (orch);
  // main 端默认填 'desktop', renderer 不用传
  client?: 'desktop' | 'web' | 'remote'
}

export interface IpcRateToolCallArg {
  // 按 tool_name 评最近一条调用（桌面拿不到 mcp.tool_calls.id，tool_use_id 跟它无链）
  tool_name: string
  rating: MessageRating
  category?: MessageRatingCategory
  note?: string
}

// KE 后端响应统一格式
export interface RateResponse {
  ok: boolean
  // 重复打分时 KE 返 replaced=true (覆盖了旧记录)
  replaced?: boolean
  // 不可达/失败时
  error?: string
  detail?: string
}

// === Bug 记忆库 (2026-05-28 phase A+) ===
// 老板痛点: bug 修了第二次还要修. desktop 端三件套:
// 1. 全局日志捕获 (client_logs) - 自动批量推 KE
// 2. 🐛 报 bug 按钮 + Bug 库 UI - 老板一键标 bug, 看历史
// 3. 启动期 Claude inject 未修 bug 列表 (--append-system-prompt) 主动避坑

export type BugTag =
  | 'ui'
  | 'ipc'
  | 'ke'
  | 'claude'
  | 'electron'
  | 'data'
  | 'other'

export interface BugRecord {
  bug_id: string
  title: string
  symptom: string
  trigger_conditions?: string
  tags?: BugTag[]
  root_cause?: string
  fix_recipe?: string
  fix_applied: boolean
  occurrences: number
  first_seen: string
  last_seen: string
  client_log_ids?: string[]
}

export interface IpcReportBugArg {
  title: string
  symptom: string
  trigger_conditions?: string
  tags?: BugTag[]
  // MVP 先留空, 后期可扩展自动从最近 30s 日志抽
  client_log_ids?: string[]
  // 'desktop' / 'web' / 'remote'; main 端默认填 'desktop'
  client?: 'desktop' | 'web' | 'remote'
  // 报 bug 时正在打开的 session_id (可空)
  session_id?: string
  // 报 bug 时关联的 message_id / tool_use_id (可空)
  message_id?: string
  tool_use_id?: string
}

export interface IpcListBugsArg {
  // 默认 true: 只看未修
  unfixed_only?: boolean
  // 多 tag OR 过滤; 不传 = 全部
  tags?: BugTag[]
  // 默认 50
  limit?: number
}

export interface IpcUpdateBugArg {
  bug_id: string
  // 任意子集; 至少传一个
  fix_applied?: boolean
  root_cause?: string
  fix_recipe?: string
  title?: string
  symptom?: string
  trigger_conditions?: string
  tags?: BugTag[]
}

export interface ReportBugResponse {
  ok: boolean
  bug_id?: string
  // 重复 title+symptom 时 KE 返 deduped=true (occurrences++)
  deduped?: boolean
  error?: string
  detail?: string
}

export interface ListBugsResponse {
  ok: boolean
  bugs?: BugRecord[]
  error?: string
  detail?: string
}

export interface UpdateBugResponse {
  ok: boolean
  bug?: BugRecord
  error?: string
  detail?: string
}

// === 原生分析界面 MVP (蓝图 §6 看见+决策, 2026-06-02) ===
// 桌面 renderer 自研 BI. 全程纯加法 + 只读为主, 写侧 (markHandled/markExpected)
// 跟现有 cron 写的异动/诊断数据共表. fail-open: 查空显空态不崩.

// 1) 全局健康趋势 (近 days 天按日聚合, 多指标折线)
export interface IpcAnalyticsGlobalHealthArg {
  days?: number          // 默认 14
  platform?: string      // 默认 'douyin' (先抖音)
}
// 一个指标的一条时间序列
export interface MetricSeries {
  metric_name: string
  // 数据最新日 (该指标在 mvp_daily_metric 里 max(date)); UI 用来标 freshness
  as_of: string | null
  points: { date: string; value: number }[]
}
export interface AnalyticsGlobalHealthResult {
  ok: boolean
  platform: string
  days: number
  series: MetricSeries[]
  error?: string
}

// 2) 异动卡片 (未处理 + 未 expected, 按 severity + detected_at 排)
export interface IpcAnalyticsAnomaliesArg {
  limit?: number         // 默认 30
}
export interface AnomalyCard {
  id: number
  sku_id: string
  sku_name: string | null
  severity: string | null     // critical / warning / info ...
  metric_name: string | null
  rule_id: string | null
  description: string | null
  delta_pct: number | null
  detected_at: string
  as_of: string | null        // 异动数据快照时间 (判过期: as_of 超 24h 置灰)
  platform: string | null
  baseline_value: number | null
  today_value: number | null
  expected: boolean
}
export interface AnalyticsAnomaliesResult {
  ok: boolean
  anomalies: AnomalyCard[]
  error?: string
}

// 3) 平台→品类→sku 下钻 (v_metric_rollup; 先抖音)
export interface IpcAnalyticsDrilldownArg {
  metric_name: string
  days?: number          // 默认 14
  platform?: string      // 默认 'douyin'
}
export interface DrilldownSkuNode {
  sku_id: string
  sku_name: string | null
  value_sum: number
  row_count: number
}
export interface DrilldownCategoryNode {
  category: string
  value_sum: number
  row_count: number
  skus: DrilldownSkuNode[]
}
export interface DrilldownPlatformNode {
  platform: string
  value_sum: number
  row_count: number
  categories: DrilldownCategoryNode[]
}
export interface AnalyticsDrilldownResult {
  ok: boolean
  metric_name: string
  days: number
  // 数据最新日
  as_of: string | null
  platforms: DrilldownPlatformNode[]
  error?: string
}

// 4) 诊断官改进建议 (mode='analysis' 且 status='open')
export interface IpcAnalyticsProposalsArg {
  limit?: number         // 默认 50
}
export interface ProposalCard {
  id: string
  mode: string
  source: string
  title: string
  observation: string
  hypothesis: string | null
  priority: number
  priority_reason: string | null
  confidence: string         // preliminary / ...
  sample_size: number
  occurrences: number
  status: string
  first_seen_at: string
  last_seen_at: string
}
export interface AnalyticsProposalsResult {
  ok: boolean
  proposals: ProposalCard[]
  error?: string
}

// 5) 异动处置: 已处理 / 这是预期
export interface IpcAnalyticsMarkHandledArg { id: number }
export interface IpcAnalyticsMarkExpectedArg {
  id: number
  reason?: string
  days?: number              // expected 窗口天数 (start=今天, end=今天+days), 默认 7
}
export interface AnalyticsMutateResult {
  ok: boolean
  error?: string
}

// 6) 诊断官三态拍板 (走 KE REST 复用 snooze/resolved_at 逻辑, 禁漂移)
export interface IpcAnalyticsResolveProposalArg {
  id: string
  action: 'accept' | 'ignore' | 'snooze'
  note?: string
  snooze_days?: number       // 默认 7
}

// 7) 异动归因 ("问原因" → KE REST GET /explain-anomaly; 未就绪 fail-open 提示)
export interface IpcAnalyticsExplainAnomalyArg { id: number }
export interface AnalyticsExplainResult {
  ok: boolean
  // KE 返的归因文本 (markdown / 纯文); 未就绪时 ok:false + error 提示
  explanation?: string
  error?: string
  detail?: string
}

// Main → Renderer (push via webContents.send)
export type RendererPushEvent =
  | { kind: 'session_opened'; session: SessionState; history: ChatMessage[] }
  | { kind: 'chunk'; session_id: string; message: ChatMessage }
  | { kind: 'task_done'; session_id: string; duration_ms: number; total_cost_usd: number; tokens: { input: number; output: number } }
  | { kind: 'error'; session_id?: string; error: string; detail?: string }
  | { kind: 'human_gate_new'; session_id: string; gate: { short_id: string; summary: string; tool_name: string } }
  // W7 切片 3: claude 撞 Max usage limit
  | { kind: 'usage_limit'; session_id: string; retry_at_hint: string | null; paused_session_id: string }
  // BrowserView 切片 1: tab 导航变化 (BrowserView did-navigate / did-navigate-in-page)
  | { kind: 'tab_navigated'; tab_id: string; url: string }
  // BrowserView 切片 5: tab 加载失败 / 成功 (frontend 没起时显错误页 overlay)
  | { kind: 'tab_load_failed'; tab_id: string; url: string; error_code: number; error_description: string }
  | { kind: 'tab_load_ok'; tab_id: string }

// === BrowserView 整合 切片 1: tab IPC 参数 ===
export interface TabInfo {
  id: string
  label: string
  path: string      // 相对路径, 如 '/knowledge'
  url: string       // 完整 URL, 如 'http://localhost:3000/knowledge'
  icon?: string     // lucide icon name 或 emoji
}

export interface IpcTabCreateArg extends TabInfo {}
export interface IpcTabCloseArg { id: string }
export interface IpcTabSwitchArg { id: string | null }  // null 表示切到 Agent (隐藏所有 BrowserView)
export interface IpcTabSetPathArg { id: string; path: string }
export interface IpcTabSetBoundsArg { x: number; y: number; width: number; height: number }
export interface IpcTabListResult { tabs: { id: string; url: string }[]; activeId: string | null }

// === 平台登录 (2026-06-03) ===
// 桌面「平台登录」面板: 三平台 (云图/罗盘/抖店) cookie 状态 + 登录按钮.
// platform 是登录脚本参数名 (yuntu / douyin_compass / douyin_shop_admin).
export interface IpcPlatformLoginArg {
  platform: string
}
export interface PlatformLoginResult {
  ok: boolean
  error?: string
}
export interface PlatformAuthStatusResult {
  ok: boolean
  // scout auth-status 原样: { yuntu: {has_cookies}, compass: {...}, doudian: {...} }
  status?: Record<string, { has_cookies: boolean }>
  error?: string
}

// === 主大脑模型/effort (2026-06-12) ===
// claude CLI --effort 实查支持的 5 档 (claude --help: low/medium/high/xhigh/max)
export type ClaudeEffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

// === W5-C settings ===
export interface AppSettings {
  claudeCliPath: string | null
  globalShortcut: string
  autoStart: boolean
  theme: 'light' | 'dark' | 'system'
  omniKeUrl: string
  omniPgUrl: string
  omniRedisUrl: string
  username: string
  // === W7 切片 2: 主机外远程访问 (手机/Mac 通过 cloudflared 调) ===
  orchPort: number
  // null 时 main.ts 启动期 crypto.randomBytes 自动生成 + 持久化
  // 老板通过 settings UI 看到 token 复制到手机端配置
  orchToken: string | null
  // === 新对话默认 cwd: claude code 在哪个目录跑 ===
  // 老板设计是 "claude code 当大脑 + skills 当工具", 默认必须落在 omni 项目根
  // 才能调到 .claude/skills/ 下 11 个业务 skill (cost-luru/sku-pipeline 等);
  // 用户级 ~/.claude/skills/ 55 个 + plugin skills 跟 cwd 无关永远可用.
  // createSession 不传 project_dir 时 fallback 用这个.
  defaultProjectDir: string
  // === claude spawn 思考预算 (MAX_THINKING_TOKENS env) ===
  // 默认 0(关)。2026-06-09 实测: Opus 4.8 headless 即便开了 thinking, 返回的也是**加密 thinking**
  // (明文为空、只有 signature) → 客户端看不到思维链原文; 所以开了纯白花 token。
  // >0 = 让模型多想提质量(过程仍看不到); 映射 MAX_THINKING_TOKENS (用户已显式设 env 则尊重不覆盖)。
  thinkingBudgetTokens: number
  // === 主大脑模型/effort (2026-06-12): spawn claude CLI 传 --model / --effort ===
  // null = 默认 (跟随订阅 / 终端 /model 设置)。改了下一次 spawn (下一条消息/新会话) 生效。
  claudeModel: string | null
  claudeEffort: ClaudeEffortLevel | null
  // === omni 服务起停脚本 (.bat) 路径 ===
  // 桌面已有"启动 omni.bat"/"关闭 omni.bat" 是 SoT, 不在 desktop 仓库重写
  omniStartScript: string
  omniStopScript: string
  // === BrowserView 整合 切片 1: 持久化已打开的 tab ===
  // 重启 app 自动 restore. tabs.length===0 时 UI 跟原来一样 (agent 全宽).
  openTabs: TabInfo[]
  activeTabId: string | null
}

// ============================================================================
// 桌面分析面 2.0 — 强可视化原生 BI (蓝图 §6 看见+决策, 2026-06-03)
// ============================================================================
//
// 在 MVP (globalHealth/anomalies/drilldown/proposals) 之上**纯加法**升级:
//   - 全局控件: 时间窗 + 维度筛选器 (平台/品类/SKU/人群层/渠道) → 改了重切所有图
//   - 两面 tab: 老板面 (经营状况/趋势/问题) + 操盘手面 (人群/产品/价格/变化)
//   - 全套图型 (recharts): 单值卡/趋势线/排行榜/漏斗/占比环/对比柱/明细表
//   - 同行对标: 每个核心 KPI 旁显示 vs 同行分位 (读 mvp_industry_benchmark)
//   - 下钻无极限: 大盘→平台→品类→SKU→渠道→单条 (v_metric_rollup + mvp_daily_metric)
//   - AI 综合分析: 读 KE REST (sibling agent 出), fail-open 未就绪时降级提示
//
// 取数链路: renderer → IPC → pg 直查 (analytics-queries.ts) + KE REST (AI/问数/归因).
// 全 fail-open: 查空显空态, KE 不可达返 ok:false 不崩.

// --- 全局控件: 时间窗 + 维度筛选 (renderer 持有 SoT, 透传给每个取数 IPC) ---
export type AnalyticsRangePreset = 'today' | '7d' | '30d' | 'this_month' | 'custom'
export interface AnalyticsRange {
  preset: AnalyticsRangePreset
  // custom 时用; 非 custom 时 main 按 preset 自算 (renderer 也算一份显示)
  start?: string  // YYYY-MM-DD
  end?: string    // YYYY-MM-DD
}
// 维度筛选: 任意字段缺省 = 不筛 (全局大盘). sku_id='_SHOP_' 是全店哨兵.
export interface AnalyticsFilter {
  platform?: string       // 默认 'douyin'
  category?: string       // 品类 (mvp_sku.category); '' / undefined = 全部
  sku_id?: string         // 单 SKU 下钻; undefined = 跨 SKU 汇总
  audience_layer?: string // 人群层 a1..a5 (5A); 只在人群相关图生效
  channel?: string        // 渠道 (自然/付费/达人...); 预留
}
// 取数通用入参 = 时间窗 + 维度 (大部分 IPC 都吃这个壳)
export interface AnalyticsQueryArg {
  range: AnalyticsRange
  filter?: AnalyticsFilter
}

// --- 维度选项 (筛选器下拉用): 平台/品类/SKU 实际可选值 ---
export interface AnalyticsDimensionsResult {
  ok: boolean
  platforms: string[]
  categories: string[]
  skus: { sku_id: string; name: string | null }[]
  error?: string
}

// --- 单值卡 (KPI snapshot): 当前值 + 同比/环比 + 同行分位 ---
export interface MetricKpi {
  metric_name: string
  label: string            // 中文名
  value: number | null     // 当前窗口聚合值 (sum 或 latest, 按指标语义)
  unit: string             // '元' / '单' / '%' / '分' / '名' / ''
  agg: 'sum' | 'latest' | 'avg'  // 聚合方式 (金额 sum, 评分 latest, 转化率 avg)
  as_of: string | null
  // 环比 (当前窗口 vs 上一个等长窗口)
  prev_value: number | null
  mom_pct: number | null   // (value-prev)/prev; null=无对比基准
  // 同比 (vs 去年同期; 数据不足时 null)
  yoy_value: number | null
  yoy_pct: number | null
  // 同行对标 (读 mvp_industry_benchmark; 没数据时全 null)
  industry_avg: number | null
  industry_top: number | null
  percentile: number | null   // 0-1, 你在同行的分位
  industry_rank: number | null
  // sum/avg 型指标在窗口内实际有数据的天数 (给"自家日均"与覆盖率提示用; latest 型为 null)
  covered_days?: number | null
  // 越小越好的指标 (rank 类) 翻转涨跌色用
  lower_is_better: boolean
}
export interface AnalyticsKpiSnapshotResult {
  ok: boolean
  kpis: MetricKpi[]
  error?: string
}

// --- 趋势线 (带同比环比序列叠加 + 可选同行基准线) ---
export interface TrendPoint {
  date: string
  value: number | null
  prev?: number | null      // 上一窗口对齐点 (环比线)
  yoy?: number | null       // 去年同期对齐点 (同比线)
  industry_avg?: number | null
  industry_top?: number | null
}
export interface MetricTrend {
  metric_name: string
  label: string
  unit: string
  as_of: string | null
  points: TrendPoint[]
}
export interface AnalyticsMetricSeriesArg extends AnalyticsQueryArg {
  metric_names: string[]
  with_compare?: boolean    // 默认 true: 带环比 (上窗口) + 同比 (去年)
  with_benchmark?: boolean  // 默认 false: 带同行基准线
}
export interface AnalyticsMetricSeriesResult {
  ok: boolean
  trends: MetricTrend[]
  error?: string
}

// --- 深度下钻 (一层一层按需展开, 不一次拉满) ---
// level: 'platform' | 'category' | 'sku'. parent 指定上一层取值过滤.
export interface AnalyticsDrilldownDeepArg extends AnalyticsQueryArg {
  metric_name: string
  level: 'platform' | 'category' | 'sku'
  parent?: { platform?: string; category?: string }
}
export interface DrilldownNode {
  key: string              // 该层取值 (platform 名 / category 名 / sku_id)
  label: string            // 显示名 (sku 用 name)
  value_sum: number
  value_avg: number
  row_count: number
  share: number            // 占该层总量比 0-1
  has_children: boolean    // platform/category 有下钻, sku 是叶子
}
export interface AnalyticsDrilldownDeepResult {
  ok: boolean
  metric_name: string
  level: string
  as_of: string | null
  total: number
  nodes: DrilldownNode[]
  error?: string
}

// --- 漏斗 (曝光→点击→转化→支付) ---
export interface FunnelStage {
  key: string
  label: string
  value: number | null
  // 相对上一阶段的转化率 0-1; 第一阶段 null
  step_rate: number | null
}
export interface AnalyticsFunnelResult {
  ok: boolean
  as_of: string | null
  stages: FunnelStage[]
  error?: string
}

// --- 排行榜 (商品榜/货品结构): 某指标按 SKU 排序 ---
export interface RankRow {
  sku_id: string
  sku_name: string | null
  value: number
  share: number            // 占总量 0-1
}
export interface AnalyticsRankArg extends AnalyticsQueryArg {
  metric_name: string
  top_n?: number           // 默认 20
}
export interface AnalyticsRankResult {
  ok: boolean
  metric_name: string
  as_of: string | null
  total: number
  rows: RankRow[]
  error?: string
}

// --- 5A 人群分层 (A1-A5 资产分布 + 行业 TOP 对标) ---
export interface FiveALayer {
  layer: string            // a1..a5
  label: string            // 认知/吸引/问询/行动/拥护
  value: number | null
  prev_value: number | null
  delta_pct: number | null
}
export interface AnalyticsFiveAResult {
  ok: boolean
  as_of: string | null
  layers: FiveALayer[]
  total: number | null
  industry_rank: number | null    // 行业 5A 排名
  // 行业 TOP20/50/100 标杆 (对比你的 total 看处于哪一档)
  benchmark: { top20: number | null; top50: number | null; top100: number | null }
  // A3 蓄水专项 (覆盖率 + 流入率)
  a3_cover: number | null
  a3_inflow_rate: number | null
  error?: string
}

// --- 投后表现 (pipeline.assets ad_metrics "哪套内容真带货" 榜) ---
export interface AssetPerfRow {
  asset_id: string
  sku_id: string | null
  sku_name: string | null
  kind: string | null      // image / video
  roi: number | null
  gmv: number | null
  ctr: number | null       // 点击率
  cvr: number | null       // 转化率
  completion_rate: number | null  // 完播率
  created_at: string | null
}
export interface AnalyticsAssetPerfResult {
  ok: boolean
  rows: AssetPerfRow[]
  error?: string
}

// --- AI 综合经营分析 (KE REST; sibling agent 出, 未就绪 fail-open 降级) ---
export interface AiAnalysisSection {
  // 分层展示: observation (确定的观察) / hypothesis (推测的假设)
  layer: 'observation' | 'hypothesis' | 'recommendation' | 'other'
  title: string
  body: string             // markdown
  evidence?: string[]      // 可展开的证据 (指标/SQL/数值)
}
export interface AnalyticsAiAnalysisArg {
  range: AnalyticsRange
  filter?: AnalyticsFilter
  focus?: string           // 老板临时关注点 (注入 prompt)
  face?: 'owner' | 'operator'  // owner=经营诊断(默认) / operator=投放选品建议
}
export interface AnalyticsAiAnalysisResult {
  ok: boolean
  // 结构化分层 (KE 返结构化时用)
  sections?: AiAnalysisSection[]
  // 兜底纯文本 (KE 只返 markdown 时用)
  markdown?: string
  as_of?: string | null
  error?: string
  detail?: string
}

// --- 自然语言问数 (NL → 结果; KE REST; 未就绪 fail-open) ---
export interface AnalyticsNlQueryArg {
  question: string
  range?: AnalyticsRange
  filter?: AnalyticsFilter
}
export interface AnalyticsNlQueryResult {
  ok: boolean
  answer?: string          // markdown 回答
  // 可选: 结构化结果 (表/序列), 有则前端渲染图表
  table?: { columns: string[]; rows: (string | number | null)[][] }
  error?: string
  detail?: string
}

// --- 通用维表读取 (BI 2.0 14 张维表, 白名单防注入) ---
export interface AnalyticsDimArg {
  table: string                              // 维表名 (白名单内)
  latestOnly?: boolean                       // 只取最新一天 (按各表日期列)
  range?: AnalyticsRange                     // 给定则取"截至所选时段末的最新一日"快照(榜单随时间窗动,不随窗口聚合)
  limit?: number                             // 默认 100, 上限 500
  where?: Record<string, string | number>   // 等值过滤 (列名白名单校验)
}
export interface AnalyticsDimResult {
  ok: boolean
  table: string
  columns: string[]                          // 列名 (按 DB 返回)
  rows: Record<string, string | number | null>[]
  error?: string
}

// --- 内容效果 / 出片产能 (蓝图 §6.1 三层视图之"内容效果"; 读 pipeline schema) ---
export interface ContentFunnelStage { key: string; label: string; count: number }
export interface ContentTypeSlice { key: string; label: string; count: number; adopted: number }
export interface ContentTimePoint { week: string; count: number }
export interface AnalyticsContentProductionResult {
  ok: boolean
  as_of: string | null
  funnel: ContentFunnelStage[]               // 卖点矩阵→人群报告→脚本→素材 产能漏斗
  script_kinds: ContentTypeSlice[]           // 脚本按 kind
  asset_types: ContentTypeSlice[]            // 素材按 asset_type
  timeline: ContentTimePoint[]               // 素材按周
  totals: {
    matrix_runs: number; audience_runs: number; scripts: number; assets: number
    assets_adopted: number; assets_with_metrics: number
  }
  error?: string
}

// ============================================================================
// 经济账（BI 第 4 面，2026-06-11）
// ============================================================================
//
// 取数层 economics-queries.ts (pg 直查 accounting schema). 铁律: 桌面只看员工
// 口径 (cost_items/product_price_list 硬编码 visibility IN public+shared)，
// 老板真实成本 (visibility='real') 只走聊天 MCP tool, 桌面不碰 passphrase.
// 算账口径镜像 KE _margin_core: 仅 product+logistics 计成本 (partner_quote 排除),
// 每件成本 = unit_cost/quantity_per_unit, 共享行 (sku_id IS NULL) 对每 SKU 生效.

// --- 经济总览: 每个 active SKU 一行经济卡 (抖音口径, sale=price_min, qty=1) ---
export interface EconOverviewRow {
  sku_id: string
  sku_name: string | null
  price_min: number | null
  price_max: number | null
  unit_cost_total: number | null     // Σ(unit_cost/quantity_per_unit); 缺自有成本行时 null (不伪装 0)
  shared_cost_total: number | null   // 共享行 (sku_id IS NULL) 小计
  cost_item_count: number            // 计入的成本行数 (own + shared)
  has_own_costs: boolean             // 有自有成本行; false = 仅共享兜底, 经济字段全 null, UI 标「缺成本」
  has_components: boolean            // sku_components 有配方行 (能反查工厂条码)
  channel_fee: number | null         // sale * fee_rate
  net_profit: number | null          // sale - cost - fee
  margin_pct: number | null          // net/sale; sale<=0 或缺数 → null
  breakeven_price: number | null     // cost/(1-rate)
  breakeven_roas: number | null      // margin>0 ? 1/margin : null
}
export interface EconOverviewResult {
  ok: boolean
  rows: EconOverviewRow[]            // margin_pct DESC NULLS LAST
  fee_rate: number                   // 抖音扣点 (查不到兜底 0.05)
  fee_rate_source: 'channel_fees' | 'default'
  as_of: string | null
  // 售价 (mvp_sku) 最后更新时间 — 抖店 session 过期会静默停更, UI 超 48h 标陈旧
  price_as_of?: string | null
  error?: string
}

// --- 工厂单品 (条码) 清单: 渠道对比选择器数据源 ---
export interface EconBarcodeRow {
  barcode: string
  product_name: string
  grade: string | null
  spec: string | null
  unit_price: number | null          // 工厂出厂价
  vendor: string
  channels: string[]                 // channel_product_costs 里有数据的渠道 (tmall/jd_self/jd_pop)
  has_weight: boolean                // product_weight_list 有可用 bottle_weight_g 行
  sku_ids: string[]                  // sku_components 反查挂这个条码的 mvp_sku
}
export interface EconBarcodesResult {
  ok: boolean
  rows: EconBarcodeRow[]
  error?: string
}

// --- 渠道对比: 某条码在 tmall/jd_self/jd_pop 的价格账 + 抖音参考 ---
// jd_self 是毛保供货制、jd_pop 大多无 breakeven/actual —— 缺数据字段返 null,
// UI 显示"数据不全", 不兜底编数.
export interface EconChannelCompareArg { barcode: string }
export interface EconChannelCostRow {
  channel: string
  qty: number | null
  factory_price: number | null
  breakeven_price: number | null
  actual_price: number | null
  daily_price: number | null         // components->>'日常'
  promo_price: number | null         // components->>'大促'
  activity_price: number | null      // components->>'活动'
  profit: number | null              // components->>'利润'
  profit_rate: number | null         // components->>'利润率'
  gross_guarantee: number | null     // components->>'毛保'
  promo_fee: number | null           // components->>'推广费'
}
export interface EconDouyinRef {
  sku_id: string
  sku_name: string | null
  price_min: number | null
  unit_cost_total: number | null
  margin_pct: number | null
}
export interface EconChannelCompareResult {
  ok: boolean
  barcode: string
  rows: EconChannelCostRow[]
  // product_price_list 该条码行 (员工口径)
  price_list: { unit_price: number | null; case_price: number | null; pack_size: number | null; spec: string | null } | null
  // 抖音参考: sku_components 反查挂这个条码的 SKU, econOverview 同口径
  douyin_refs: EconDouyinRef[]
  error?: string
}

// --- 成本构成: barcode → 渠道 components 展开分类; sku_id → 抖音 cost_items 明细 ---
export interface EconCompositionArg { barcode?: string; sku_id?: string }
export interface EconChannelComponentRow {
  channel: string
  qty: number | null
  key: string
  value: number | null
}
export interface EconCompositionChannelSection {
  amounts: EconChannelComponentRow[]   // 金额段 (快递费/税额/发货成本/利润/毛保...)
  rates: EconChannelComponentRow[]     // 费率段 (税点/服务费率/利润率...)
  prices: EconChannelComponentRow[]    // 价格段 (日常/活动/大促/100ml价)
  other: EconChannelComponentRow[]     // 白名单外 key
}
export interface EconDouyinCostRow {
  category: string
  item_name: string
  unit_cost_each: number | null        // unit_cost / quantity_per_unit
  is_shared: boolean                   // sku_id IS NULL 共享行
}
export interface EconCompositionResult {
  ok: boolean
  barcode?: string
  sku_id?: string
  channel_sections?: EconCompositionChannelSection   // barcode 给定时返
  douyin_items?: EconDouyinCostRow[]                 // sku_id 给定时返
  error?: string
}

// --- 物流报价测算: 重量 (显式/配方/单条码) + 目的省 → 档位价 ---
export interface EconLogisticsQuoteArg {
  sku_id?: string
  barcode?: string
  weight_kg?: number                   // 显式重量优先
  dest_province: string
  qty?: number                         // barcode 路件数, 默认 1
}
export interface EconLogisticsQuoteResult {
  ok: boolean
  weight_kg: number | null
  weight_source: 'explicit' | 'sku_components' | 'barcode' | null
  dest_province: string
  price: number | null
  tier: { from: number; to: number | null } | null
  extra_per_kg: number | null          // >3KG 时的续重单价 (per_kg_extra 行)
  formula_note?: string                // >3KG 进位口径未确认提示
  missing_weights: string[]            // 缺重量的组件条码
  carrier: string | null
  error?: string
}

// --- 物流目的省清单 (UI 下拉; 省名有非标值, 原样返回不归一化) ---
export interface EconLogisticsProvincesResult {
  ok: boolean
  provinces: string[]
  origins: string[]
  carriers: string[]
  error?: string
}

// --- 毛利×销售联动 (估算): 窗口 GMV × 单件毛利率 → 估算毛利排行 ---
export interface EconProfitRankRow {
  sku_id: string
  sku_name: string | null
  gmv: number                          // 窗口内 gmv_paid 合计 (元)
  margin_pct: number | null
  est_gross_profit: number | null      // gmv * margin_pct
}
// --- 重爬数据 (scout 实时取数→落库, POST /api/v1/scout/metrics/ingest) ---
export interface AnalyticsIngestNowResult {
  ok: boolean
  date?: string                       // 落库日期 (Asia/Shanghai)
  metric_rows_written?: number
  benchmark_rows_written?: number
  product_rows_written?: number
  sku_synced?: number                 // 前置 SKU 同步 (g-list 价格/状态) 的 upsert 数; 失败为 undefined
  fetch_errors?: string[]             // 端点抓取失败清单 (cookie 过期会在这里出现)
  extract_errors?: string[]
  error?: string                      // scout_unreachable / 超时等
  detail?: string
}

export interface EconProfitRankResult {
  ok: boolean
  rows: EconProfitRankRow[]            // est_gross_profit DESC NULLS LAST
  estimate_note: string
  as_of: string | null
  error?: string
}

// === 工具全集面板 (2026-06-12) ===
// KE /api/v1/mcp/catalog/tools 返回的 78 个 MCP tool 目录条目;
// 桌面「🧰 工具全集」面板按 input_schema 自动生成表单, 按名执行 (catalog/exec).
export interface ToolCatalogEntry {
  name: string
  description: string
  input_schema: { type?: string; properties?: Record<string, any>; required?: string[] }
  require_approval: boolean
}

export interface ToolCatalogResult {
  ok: boolean
  count?: number
  tools?: ToolCatalogEntry[]
  error?: string
  detail?: string
}

export interface IpcExecToolArg { tool_name: string; args: Record<string, unknown> }

// === 工具模型配置面板 (2026-06-12) ===
// KE /api/v1/mcp/catalog/tool-models: 每个 LLM 工具内部调用哪个 provider/model。
// PUT 保存即热生效 (KE mtime 缓存, 无需重启); 不影响主大脑 (claude CLI --model)。
export interface ToolModelEntry {
  name: string
  provider: string
  model: string
  temperature?: number | null
  max_tokens?: number | null
  overridden: boolean
}
export interface ToolModelProviderInfo {
  name: string
  api_key_set: boolean
  default_chat_model?: string | null
}
export interface ToolModelsResult {
  ok: boolean
  tools?: ToolModelEntry[]
  default?: { provider: string; model: string; temperature?: number | null }
  providers?: ToolModelProviderInfo[]
  error?: string
  detail?: string
}
export interface IpcPutToolModelArg {
  tool_name: string
  provider: string
  model: string
  temperature?: number
  max_tokens?: number
}
export interface ToolModelMutateResult {
  ok: boolean
  effective?: Record<string, unknown>
  error?: string
  detail?: string
}
