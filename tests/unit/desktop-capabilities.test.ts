import { describe, expect, it } from 'vitest'
import {
  buildDesktopCapabilityManifest,
  resolveDesktopRendererTarget,
} from '@/main/desktop-capabilities'

describe('Desktop W6 capability manifest', () => {
  it('declares one shared renderer and keeps Host actions probe-gated', () => {
    const target = resolveDesktopRendererTarget({ isPackaged: false, appRoot: '/app', env: {} })
    const manifest = buildDesktopCapabilityManifest({
      appVersion: '0.3.6',
      target,
      env: { OMNI_WEB_BUILD_ID: 'web:abc123' },
    })

    expect(manifest).toMatchObject({
      schemaVersion: 1,
      protocolVersion: 'omni.desktop-host.v1',
      desktopBuildVersion: '0.3.6',
      renderer: {
        kind: 'shared_web', route: '/workspace', webBuildId: 'web:abc123',
        buildCompatibility: 'pending_host_handshake',
      },
      legacyRenderer: { available: true, enabled: false, recoveryFlag: 'OMNI_DESKTOP_LEGACY_RENDERER' },
      security: {
        loopbackOnly: true, rawProjectPathsExposed: false,
        fullLegacyIpcExposed: false, hostActionsEnabled: false,
      },
    })
    expect(manifest.capabilities.filter((item) => item.status === 'requires_host_bridge')).toHaveLength(3)
  })

  it('does not invent Web build compatibility and discloses legacy recovery mode', () => {
    const target = resolveDesktopRendererTarget({
      isPackaged: false,
      appRoot: '/app',
      env: { OMNI_DESKTOP_LEGACY_RENDERER: '1' },
    })
    const manifest = buildDesktopCapabilityManifest({ appVersion: '0.3.6', target, env: {} })

    expect(manifest.renderer).toMatchObject({ kind: 'legacy_desktop', webBuildId: null, buildCompatibility: 'unverified' })
    expect(manifest.legacyRenderer.enabled).toBe(true)
    expect(manifest.security.fullLegacyIpcExposed).toBe(true)
    expect(manifest.security.hostActionsEnabled).toBe(false)
  })
})
