// src/preload/preload.ts
import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC_LIST_SESSIONS,
  IPC_CREATE_SESSION,
  IPC_GET_SESSION,
  IPC_DELETE_SESSION,
  IPC_UPDATE_SESSION,
  IPC_OPEN_SESSION,
  IPC_SEND_PROMPT,
  IPC_CANCEL,
  IPC_DECIDE_GATE,
  IPC_UPLOAD_FILE,
  IPC_TRANSCRIBE_AUDIO,
  IPC_GET_SETTINGS,
  IPC_UPDATE_SETTINGS,
  IPC_DETECT_CLAUDE,
  IPC_PICK_DIRECTORY,
  IPC_OMNI_START,
  IPC_OMNI_STOP,
  IPC_OMNI_STATUS,
  IPC_PUSH_EVENT,
  IPC_TAB_CREATE,
  IPC_TAB_CLOSE,
  IPC_TAB_SWITCH,
  IPC_TAB_LIST,
  IPC_TAB_SET_PATH,
  IPC_TAB_SET_BOUNDS,
  IPC_RATE_MESSAGE,
  IPC_RATE_TOOL_CALL,
  IPC_TOOL_CATALOG,
  IPC_TOOL_EXEC,
  IPC_TOOL_MODELS_GET,
  IPC_TOOL_MODELS_PUT,
  IPC_TOOL_MODELS_DELETE,
  IPC_REPORT_BUG,
  IPC_LIST_BUGS,
  IPC_UPDATE_BUG,
  IPC_ANALYTICS_GLOBAL_HEALTH,
  IPC_ANALYTICS_ANOMALIES,
  IPC_ANALYTICS_DRILLDOWN,
  IPC_ANALYTICS_PROPOSALS,
  IPC_ANALYTICS_MARK_HANDLED,
  IPC_ANALYTICS_MARK_EXPECTED,
  IPC_ANALYTICS_RESOLVE_PROPOSAL,
  IPC_ANALYTICS_EXPLAIN_ANOMALY,
  IPC_ANALYTICS_DIMENSIONS,
  IPC_ANALYTICS_KPI_SNAPSHOT,
  IPC_ANALYTICS_METRIC_SERIES,
  IPC_ANALYTICS_DRILLDOWN_DEEP,
  IPC_ANALYTICS_FUNNEL,
  IPC_ANALYTICS_RANK,
  IPC_ANALYTICS_FIVE_A,
  IPC_ANALYTICS_ASSET_PERF,
  IPC_ANALYTICS_AI_ANALYSIS,
  IPC_ANALYTICS_NL_QUERY,
  IPC_ANALYTICS_DIM,
  IPC_ANALYTICS_CONTENT_PRODUCTION,
  IPC_ANALYTICS_ECON_OVERVIEW,
  IPC_ANALYTICS_ECON_BARCODES,
  IPC_ANALYTICS_ECON_CHANNEL_COMPARE,
  IPC_ANALYTICS_ECON_COMPOSITION,
  IPC_ANALYTICS_ECON_LOGISTICS_QUOTE,
  IPC_ANALYTICS_ECON_LOGISTICS_PROVINCES,
  IPC_ANALYTICS_ECON_PROFIT_RANK,
  IPC_ANALYTICS_INGEST_NOW,
  IPC_PLATFORM_LOGIN,
  IPC_PLATFORM_AUTH_STATUS,
  IPC_MEDIA_DOWNLOAD,
  IPC_DESKTOP_CAPABILITIES,
} from '@shared/ipc-channels'
import type {
  SessionState, ChatMessage, RendererPushEvent,
  IpcCreateSessionArg, IpcUpdateSessionArg, IpcSendPromptArg,
  IpcDecideGateArg, IpcUploadFileArg, IpcTranscribeAudioArg, TranscribeResponse, AppSettings,
  TabInfo, IpcTabListResult,
  IpcRateMessageArg, IpcRateToolCallArg, RateResponse,
  IpcExecToolArg, ToolCatalogResult,
  ToolModelsResult, IpcPutToolModelArg, ToolModelMutateResult,
  IpcReportBugArg, IpcListBugsArg, IpcUpdateBugArg,
  ReportBugResponse, ListBugsResponse, UpdateBugResponse,
  IpcAnalyticsGlobalHealthArg, IpcAnalyticsAnomaliesArg, IpcAnalyticsDrilldownArg,
  IpcAnalyticsProposalsArg, IpcAnalyticsMarkHandledArg, IpcAnalyticsMarkExpectedArg,
  IpcAnalyticsResolveProposalArg, IpcAnalyticsExplainAnomalyArg,
  AnalyticsGlobalHealthResult, AnalyticsAnomaliesResult, AnalyticsDrilldownResult,
  AnalyticsProposalsResult, AnalyticsMutateResult, AnalyticsExplainResult,
  AnalyticsQueryArg, AnalyticsDimensionsResult, AnalyticsKpiSnapshotResult,
  AnalyticsMetricSeriesArg, AnalyticsMetricSeriesResult,
  AnalyticsDrilldownDeepArg, AnalyticsDrilldownDeepResult,
  AnalyticsFunnelResult, AnalyticsRankArg, AnalyticsRankResult,
  AnalyticsFiveAResult, AnalyticsAssetPerfResult,
  AnalyticsAiAnalysisArg, AnalyticsAiAnalysisResult,
  AnalyticsNlQueryArg, AnalyticsNlQueryResult,
  AnalyticsDimArg, AnalyticsDimResult,
  AnalyticsContentProductionResult,
  AnalyticsRange,
  EconOverviewResult, EconBarcodesResult, EconChannelCompareArg, EconChannelCompareResult,
  EconCompositionArg, EconCompositionResult, EconLogisticsQuoteArg, EconLogisticsQuoteResult,
  EconLogisticsProvincesResult, EconProfitRankResult, AnalyticsIngestNowResult,
  PlatformLoginResult, PlatformAuthStatusResult,
  IpcMediaDownloadArg, MediaDownloadResult,
  DesktopCapabilityManifest,
} from '@shared/types'

const api = {
  listSessions: (): Promise<SessionState[]> => ipcRenderer.invoke(IPC_LIST_SESSIONS, {}),
  createSession: (arg: IpcCreateSessionArg): Promise<SessionState> => ipcRenderer.invoke(IPC_CREATE_SESSION, arg),
  getSession: (id: string): Promise<SessionState> => ipcRenderer.invoke(IPC_GET_SESSION, { id }),
  deleteSession: (id: string): Promise<{ success: boolean }> => ipcRenderer.invoke(IPC_DELETE_SESSION, { id }),
  updateSession: (arg: IpcUpdateSessionArg): Promise<SessionState> => ipcRenderer.invoke(IPC_UPDATE_SESSION, arg),
  openSession: (id: string): Promise<{ session: SessionState; history: ChatMessage[] }> =>
    ipcRenderer.invoke(IPC_OPEN_SESSION, { id }),
  sendPrompt: (arg: IpcSendPromptArg): Promise<{ ok: boolean }> => ipcRenderer.invoke(IPC_SEND_PROMPT, arg),
  cancel: (sessionId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IPC_CANCEL, { session_id: sessionId }),
  decideGate: (arg: IpcDecideGateArg): Promise<{ ok: boolean }> => ipcRenderer.invoke(IPC_DECIDE_GATE, arg),
  uploadFile: (arg: IpcUploadFileArg): Promise<{ url: string; filename: string; size: number; mime: string }> =>
    ipcRenderer.invoke(IPC_UPLOAD_FILE, arg),
  // 本地语音转文字: 录音 ArrayBuffer → main → KE faster-whisper → 文字
  transcribeAudio: (arg: IpcTranscribeAudioArg): Promise<TranscribeResponse> =>
    ipcRenderer.invoke(IPC_TRANSCRIBE_AUDIO, arg),
  // 全量多模态: 内联图/视频"下载"按钮 → main 弹保存框落盘
  downloadMedia: (arg: IpcMediaDownloadArg): Promise<MediaDownloadResult> =>
    ipcRenderer.invoke(IPC_MEDIA_DOWNLOAD, arg),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke(IPC_GET_SETTINGS),
  updateSettings: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke(IPC_UPDATE_SETTINGS, patch),
  detectClaude: (): Promise<string | null> => ipcRenderer.invoke(IPC_DETECT_CLAUDE),
  pickDirectory: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke(IPC_PICK_DIRECTORY, { defaultPath }),
  omniStart: (): Promise<{ ok: boolean; script: string; error?: string }> =>
    ipcRenderer.invoke(IPC_OMNI_START),
  omniStop: (): Promise<{ ok: boolean; script: string; error?: string }> =>
    ipcRenderer.invoke(IPC_OMNI_STOP),
  omniStatus: (): Promise<{
    backend: 'up' | 'down' | 'unknown'
    frontend: 'up' | 'down' | 'unknown'
    backendDetail?: string
    frontendDetail?: string
  }> => ipcRenderer.invoke(IPC_OMNI_STATUS),
  onPush: (handler: (event: RendererPushEvent) => void): (() => void) => {
    const listener = (_e: unknown, event: RendererPushEvent) => handler(event)
    ipcRenderer.on(IPC_PUSH_EVENT, listener)
    return () => ipcRenderer.removeListener(IPC_PUSH_EVENT, listener)
  },
  // === BrowserView 整合 切片 1: tab 操作 ===
  tabCreate: (arg: TabInfo): Promise<{ ok: boolean }> => ipcRenderer.invoke(IPC_TAB_CREATE, arg),
  tabClose: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(IPC_TAB_CLOSE, { id }),
  tabSwitch: (id: string | null): Promise<{ ok: boolean }> => ipcRenderer.invoke(IPC_TAB_SWITCH, { id }),
  tabList: (): Promise<IpcTabListResult> => ipcRenderer.invoke(IPC_TAB_LIST),
  tabSetPath: (id: string, path: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC_TAB_SET_PATH, { id, path }),
  tabSetBounds: (rect: { x: number; y: number; width: number; height: number }): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(IPC_TAB_SET_BOUNDS, rect),
  // === 反馈飞轮 (2026-05-28 phase A) ===
  rateMessage: (arg: IpcRateMessageArg): Promise<RateResponse> =>
    ipcRenderer.invoke(IPC_RATE_MESSAGE, arg),
  rateToolCall: (arg: IpcRateToolCallArg): Promise<RateResponse> =>
    ipcRenderer.invoke(IPC_RATE_TOOL_CALL, arg),
  // === 工具全集面板 (2026-06-12) ===
  getToolCatalog: (): Promise<ToolCatalogResult> =>
    ipcRenderer.invoke(IPC_TOOL_CATALOG),
  execTool: (arg: IpcExecToolArg): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke(IPC_TOOL_EXEC, arg),
  // === 工具模型配置面板 (2026-06-12): 工具内部 LLM 的 provider/model, 保存即热生效 ===
  getToolModels: (): Promise<ToolModelsResult> =>
    ipcRenderer.invoke(IPC_TOOL_MODELS_GET),
  putToolModel: (arg: IpcPutToolModelArg): Promise<ToolModelMutateResult> =>
    ipcRenderer.invoke(IPC_TOOL_MODELS_PUT, arg),
  deleteToolModel: (toolName: string): Promise<ToolModelMutateResult> =>
    ipcRenderer.invoke(IPC_TOOL_MODELS_DELETE, { tool_name: toolName }),
  // === Bug 记忆库 (2026-05-28 phase A+) ===
  reportBug: (arg: IpcReportBugArg): Promise<ReportBugResponse> =>
    ipcRenderer.invoke(IPC_REPORT_BUG, arg),
  listBugs: (arg: IpcListBugsArg = {}): Promise<ListBugsResponse> =>
    ipcRenderer.invoke(IPC_LIST_BUGS, arg),
  updateBug: (arg: IpcUpdateBugArg): Promise<UpdateBugResponse> =>
    ipcRenderer.invoke(IPC_UPDATE_BUG, arg),
  // === 原生分析界面 MVP (蓝图 §6 看见+决策, 2026-06-02) ===
  analytics: {
    globalHealth: (arg: IpcAnalyticsGlobalHealthArg = {}): Promise<AnalyticsGlobalHealthResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_GLOBAL_HEALTH, arg),
    anomalies: (arg: IpcAnalyticsAnomaliesArg = {}): Promise<AnalyticsAnomaliesResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ANOMALIES, arg),
    drilldown: (arg: IpcAnalyticsDrilldownArg): Promise<AnalyticsDrilldownResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_DRILLDOWN, arg),
    proposals: (arg: IpcAnalyticsProposalsArg = {}): Promise<AnalyticsProposalsResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_PROPOSALS, arg),
    markHandled: (arg: IpcAnalyticsMarkHandledArg): Promise<AnalyticsMutateResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_MARK_HANDLED, arg),
    markExpected: (arg: IpcAnalyticsMarkExpectedArg): Promise<AnalyticsMutateResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_MARK_EXPECTED, arg),
    resolveProposal: (arg: IpcAnalyticsResolveProposalArg): Promise<AnalyticsMutateResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_RESOLVE_PROPOSAL, arg),
    explainAnomaly: (arg: IpcAnalyticsExplainAnomalyArg): Promise<AnalyticsExplainResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_EXPLAIN_ANOMALY, arg),
    // === 桌面分析面 2.0 强可视化 BI (蓝图 §6, 2026-06-03) ===
    dimensions: (): Promise<AnalyticsDimensionsResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_DIMENSIONS),
    kpiSnapshot: (arg: AnalyticsQueryArg & { metric_names: string[] }): Promise<AnalyticsKpiSnapshotResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_KPI_SNAPSHOT, arg),
    metricSeries: (arg: AnalyticsMetricSeriesArg): Promise<AnalyticsMetricSeriesResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_METRIC_SERIES, arg),
    drilldownDeep: (arg: AnalyticsDrilldownDeepArg): Promise<AnalyticsDrilldownDeepResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_DRILLDOWN_DEEP, arg),
    funnel: (arg: AnalyticsQueryArg): Promise<AnalyticsFunnelResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_FUNNEL, arg),
    rank: (arg: AnalyticsRankArg): Promise<AnalyticsRankResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_RANK, arg),
    fiveA: (arg: AnalyticsQueryArg): Promise<AnalyticsFiveAResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_FIVE_A, arg),
    assetPerf: (arg: { limit?: number } = {}): Promise<AnalyticsAssetPerfResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ASSET_PERF, arg),
    aiAnalysis: (arg: AnalyticsAiAnalysisArg): Promise<AnalyticsAiAnalysisResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_AI_ANALYSIS, arg),
    nlQuery: (arg: AnalyticsNlQueryArg): Promise<AnalyticsNlQueryResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_NL_QUERY, arg),
    dim: (arg: AnalyticsDimArg): Promise<AnalyticsDimResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_DIM, arg),
    contentProduction: (): Promise<AnalyticsContentProductionResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_CONTENT_PRODUCTION),
    // === 经济账（BI 第 4 面，2026-06-11; 员工口径, 真实成本只走聊天 MCP tool） ===
    econOverview: (): Promise<EconOverviewResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_OVERVIEW),
    econBarcodes: (): Promise<EconBarcodesResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_BARCODES),
    econChannelCompare: (arg: EconChannelCompareArg): Promise<EconChannelCompareResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_CHANNEL_COMPARE, arg),
    econComposition: (arg: EconCompositionArg): Promise<EconCompositionResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_COMPOSITION, arg),
    econLogisticsQuote: (arg: EconLogisticsQuoteArg): Promise<EconLogisticsQuoteResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_LOGISTICS_QUOTE, arg),
    econLogisticsProvinces: (): Promise<EconLogisticsProvincesResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_LOGISTICS_PROVINCES),
    econProfitRank: (arg: { range: AnalyticsRange }): Promise<EconProfitRankResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_ECON_PROFIT_RANK, arg),
    ingestNow: (): Promise<AnalyticsIngestNowResult> =>
      ipcRenderer.invoke(IPC_ANALYTICS_INGEST_NOW),
  },
  // === 平台登录 (2026-06-03) ===
  platformLogin: (platform: string): Promise<PlatformLoginResult> =>
    ipcRenderer.invoke(IPC_PLATFORM_LOGIN, { platform }),
  platformAuthStatus: (): Promise<PlatformAuthStatusResult> =>
    ipcRenderer.invoke(IPC_PLATFORM_AUTH_STATUS),
}

const desktopHost = {
  getCapabilities: (): Promise<DesktopCapabilityManifest> =>
    ipcRenderer.invoke(IPC_DESKTOP_CAPABILITIES),
}

contextBridge.exposeInMainWorld('omniDesktop', desktopHost)
if (process.env.OMNI_DESKTOP_LEGACY_RENDERER === '1') {
  contextBridge.exposeInMainWorld('api', api)
}

export type OmniDesktopApi = typeof api
export type OmniDesktopHostApi = typeof desktopHost
