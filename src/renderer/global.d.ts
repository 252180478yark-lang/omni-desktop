// src/renderer/global.d.ts
import type { OmniDesktopApi } from '../preload/preload'

declare global {
  interface Window {
    api: OmniDesktopApi
  }
}

export {}
