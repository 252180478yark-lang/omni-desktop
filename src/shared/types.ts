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

// === 前端渲染用的统一消息结构 ===
export interface ChatMessage {
  id: string
  session_id: string
  role: 'user' | 'assistant' | 'tool_call' | 'tool_result' | 'human_gate' | 'system'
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
  // role='human_gate' 时
  gate_short_id?: string
  gate_summary?: string
  gate_decision?: 'pending' | 'approved' | 'rejected'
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
  // 才能调到 .claude/skills/ 下 7 个业务 skill (cost-luru/sku-pipeline 等);
  // 用户级 ~/.claude/skills/ 55 个 + plugin skills 跟 cwd 无关永远可用.
  // createSession 不传 project_dir 时 fallback 用这个.
  defaultProjectDir: string
  // === omni 服务起停脚本 (.bat) 路径 ===
  // 桌面已有"启动 omni.bat"/"关闭 omni.bat" 是 SoT, 不在 desktop 仓库重写
  omniStartScript: string
  omniStopScript: string
  // === BrowserView 整合 切片 1: 持久化已打开的 tab ===
  // 重启 app 自动 restore. tabs.length===0 时 UI 跟原来一样 (agent 全宽).
  openTabs: TabInfo[]
  activeTabId: string | null
}
