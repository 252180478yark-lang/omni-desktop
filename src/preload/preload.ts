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
} from '@shared/ipc-channels'
import type {
  SessionState, ChatMessage, RendererPushEvent,
  IpcCreateSessionArg, IpcUpdateSessionArg, IpcSendPromptArg,
  IpcDecideGateArg, IpcUploadFileArg, AppSettings,
  TabInfo, IpcTabListResult,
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
}

contextBridge.exposeInMainWorld('api', api)

export type OmniDesktopApi = typeof api
