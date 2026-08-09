import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DesktopCapabilityManifest } from '@shared/types'

export const DESKTOP_HOST_PROTOCOL_VERSION = 'omni.desktop-host.v1'
export const DEFAULT_WEB_ORIGIN = 'http://localhost:3000'
export const LEGACY_RENDERER_FLAG = 'OMNI_DESKTOP_LEGACY_RENDERER'

export type DesktopRendererTarget =
  | { mode: 'shared-web'; url: string; origin: string }
  | { mode: 'legacy'; url: string; origin: string }
  | { mode: 'legacy'; file: string }

interface RendererTargetOptions {
  isPackaged: boolean
  appRoot: string
  env?: NodeJS.ProcessEnv
}

function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

function loopbackOrigin(value: string | undefined, fallback: string): string {
  try {
    const candidate = new URL((value || fallback).trim())
    if (!['http:', 'https:'].includes(candidate.protocol) || !isLoopbackHostname(candidate.hostname)) {
      return fallback
    }
    return candidate.origin
  } catch {
    return fallback
  }
}

export function legacyRendererEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[LEGACY_RENDERER_FLAG] === '1'
}

export function resolveDesktopRendererTarget({
  isPackaged,
  appRoot,
  env = process.env,
}: RendererTargetOptions): DesktopRendererTarget {
  if (legacyRendererEnabled(env)) {
    if (isPackaged) {
      return { mode: 'legacy', file: path.join(appRoot, 'dist-renderer', 'index.html') }
    }
    const origin = loopbackOrigin(env.OMNI_LEGACY_RENDERER_URL, 'http://localhost:5173')
    return { mode: 'legacy', origin, url: origin }
  }

  const origin = loopbackOrigin(env.OMNI_WEB_ORIGIN, DEFAULT_WEB_ORIGIN)
  const url = new URL('/workspace', origin)
  url.searchParams.set('surface', 'desktop')
  return { mode: 'shared-web', origin, url: url.toString() }
}

export function isAllowedDesktopNavigation(url: string, target: DesktopRendererTarget): boolean {
  try {
    const candidate = new URL(url)
    if ('file' in target) return candidate.href === pathToFileURL(target.file).href
    return candidate.origin === target.origin
  } catch {
    return false
  }
}

interface ManifestOptions {
  appVersion: string
  target: DesktopRendererTarget
  env?: NodeJS.ProcessEnv
}

export function buildDesktopCapabilityManifest({
  appVersion,
  target,
  env = process.env,
}: ManifestOptions): DesktopCapabilityManifest {
  const webBuildId = env.OMNI_WEB_BUILD_ID?.trim() || null
  return {
    schemaVersion: 1,
    protocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
    desktopBuildVersion: appVersion,
    renderer: {
      kind: target.mode === 'shared-web' ? 'shared_web' : 'legacy_desktop',
      route: target.mode === 'shared-web' ? '/workspace' : null,
      origin: 'origin' in target ? target.origin : null,
      webBuildId,
      buildCompatibility: webBuildId ? 'pending_host_handshake' : 'unverified',
    },
    legacyRenderer: {
      available: true,
      enabled: target.mode === 'legacy',
      recoveryFlag: LEGACY_RENDERER_FLAG,
    },
    security: {
      loopbackOnly: true,
      rawProjectPathsExposed: false,
      fullLegacyIpcExposed: target.mode === 'legacy',
      hostActionsEnabled: false,
    },
    capabilities: [
      { id: 'desktop.tray', status: 'available', transport: 'electron_main' },
      { id: 'desktop.shortcuts', status: 'available', transport: 'electron_main' },
      { id: 'desktop.recovery', status: 'available', transport: 'electron_main' },
      { id: 'host.provider_adapter', status: 'requires_host_bridge', transport: 'localhost_host_bridge' },
      { id: 'host.local_files', status: 'requires_host_bridge', transport: 'localhost_host_bridge' },
      { id: 'host.visible_auth', status: 'requires_host_bridge', transport: 'localhost_host_bridge' },
    ],
  }
}
