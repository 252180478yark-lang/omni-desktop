// src/renderer/global.d.ts
import type { OmniDesktopApi, OmniDesktopHostApi } from '../preload/preload'

declare global {
  interface Window {
    api: OmniDesktopApi
    omniDesktop: OmniDesktopHostApi
  }
}

export {}
