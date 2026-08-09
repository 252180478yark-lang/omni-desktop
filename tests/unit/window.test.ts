import { describe, expect, it } from 'vitest'
import {
  isAllowedDesktopNavigation,
  resolveDesktopRendererTarget,
} from '@/main/desktop-capabilities'

describe('Desktop W6 renderer target', () => {
  it('loads the shared loopback workspace by default', () => {
    const target = resolveDesktopRendererTarget({ isPackaged: false, appRoot: '/app', env: {} })
    expect(target).toEqual({
      mode: 'shared-web',
      origin: 'http://localhost:3000',
      url: 'http://localhost:3000/workspace?surface=desktop',
    })
  })

  it('accepts a loopback override and rejects a remote renderer origin', () => {
    expect(resolveDesktopRendererTarget({
      isPackaged: false,
      appRoot: '/app',
      env: { OMNI_WEB_ORIGIN: 'http://127.0.0.1:23604' },
    })).toMatchObject({ origin: 'http://127.0.0.1:23604' })
    expect(resolveDesktopRendererTarget({
      isPackaged: false,
      appRoot: '/app',
      env: { OMNI_WEB_ORIGIN: 'https://example.com' },
    })).toMatchObject({ origin: 'http://localhost:3000' })
  })

  it('restores the retained renderer only under the explicit flag', () => {
    const dev = resolveDesktopRendererTarget({
      isPackaged: false,
      appRoot: '/app',
      env: { OMNI_DESKTOP_LEGACY_RENDERER: '1', OMNI_LEGACY_RENDERER_URL: 'http://127.0.0.1:5173' },
    })
    const packaged = resolveDesktopRendererTarget({
      isPackaged: true,
      appRoot: '/app',
      env: { OMNI_DESKTOP_LEGACY_RENDERER: '1' },
    })
    expect(dev).toEqual({ mode: 'legacy', origin: 'http://127.0.0.1:5173', url: 'http://127.0.0.1:5173' })
    expect(packaged).toEqual({ mode: 'legacy', file: '/app/dist-renderer/index.html' })
  })

  it('allows same-origin routes and blocks navigation that would inherit preload', () => {
    const target = resolveDesktopRendererTarget({ isPackaged: false, appRoot: '/app', env: {} })
    expect(isAllowedDesktopNavigation('http://localhost:3000/workspace/execution', target)).toBe(true)
    expect(isAllowedDesktopNavigation('https://example.com/workspace', target)).toBe(false)
    expect(isAllowedDesktopNavigation('javascript:alert(1)', target)).toBe(false)
  })
})
