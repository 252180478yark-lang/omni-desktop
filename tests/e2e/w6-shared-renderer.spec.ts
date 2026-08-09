import { createServer, type Server } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test'

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')

const sharedHtml = `<!doctype html>
<html>
  <body>
    <main data-business-renderer="shared-web" data-context-id="context:test">Omni Workspace</main>
    <pre id="capabilities">loading</pre>
    <script>
      window.omniDesktop.getCapabilities().then((manifest) => {
        document.querySelector('#capabilities').textContent = JSON.stringify(manifest)
      })
    </script>
  </body>
</html>`

async function startWebRenderer(): Promise<{ origin: string; close: () => Promise<void> }> {
  const server: Server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(sharedHtml)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('failed to bind test Web renderer')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  }
}

async function closeApp(app: ElectronApplication | undefined): Promise<void> {
  if (app) await app.close()
}

test('default Desktop uses the browser renderer with only the versioned Host manifest', async () => {
  const web = await startWebRenderer()
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: [appRoot],
      env: {
        ...process.env,
        OMNI_WEB_ORIGIN: web.origin,
        OMNI_WEB_BUILD_ID: 'web:test-build',
        OMNI_DESKTOP_LEGACY_RENDERER: '0',
      },
      timeout: 30000,
    })
    const window = await app.firstWindow()
    await expect(window.locator('[data-context-id="context:test"]')).toBeVisible()

    const rendererUrl = new URL(window.url())
    expect(rendererUrl.origin).toBe(web.origin)
    expect(rendererUrl.pathname).toBe('/workspace')
    expect(rendererUrl.searchParams.get('surface')).toBe('desktop')
    expect(await (await fetch(window.url())).text()).toContain('data-context-id="context:test"')

    await expect(window.locator('#capabilities')).toContainText('omni.desktop-host.v1')
    const exposed = await window.evaluate(() => ({
      legacyApi: typeof window.api,
      hostApi: typeof window.omniDesktop?.getCapabilities,
    }))
    expect(exposed).toEqual({ legacyApi: 'undefined', hostApi: 'function' })

    const manifest = JSON.parse(await window.locator('#capabilities').textContent() || '{}')
    expect(manifest).toMatchObject({
      protocolVersion: 'omni.desktop-host.v1',
      renderer: {
        kind: 'shared_web',
        route: '/workspace',
        webBuildId: 'web:test-build',
        buildCompatibility: 'pending_host_handshake',
      },
      legacyRenderer: { available: true, enabled: false },
      security: {
        loopbackOnly: true,
        rawProjectPathsExposed: false,
        fullLegacyIpcExposed: false,
        hostActionsEnabled: false,
      },
    })

    await window.evaluate(() => { window.location.href = 'https://example.com/escaped' })
    await window.waitForTimeout(500)
    expect(new URL(window.url()).origin).toBe(web.origin)
  } finally {
    await closeApp(app)
    await web.close()
  }
})

test('explicit recovery flag restores the retained renderer and its legacy IPC bridge', async () => {
  const web = await startWebRenderer()
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: [appRoot],
      env: {
        ...process.env,
        OMNI_DESKTOP_LEGACY_RENDERER: '1',
        OMNI_LEGACY_RENDERER_URL: web.origin,
      },
      timeout: 30000,
    })
    const window = await app.firstWindow()
    await expect(window.locator('[data-business-renderer="shared-web"]')).toBeVisible()
    expect(new URL(window.url()).pathname).toBe('/')

    await expect(window.locator('#capabilities')).toContainText('legacy_desktop')
    const state = await window.evaluate(async () => ({
      legacyApi: typeof window.api,
      manifest: await window.omniDesktop.getCapabilities(),
    }))
    expect(state.legacyApi).toBe('object')
    expect(state.manifest).toMatchObject({
      renderer: { kind: 'legacy_desktop', route: null },
      legacyRenderer: { enabled: true, recoveryFlag: 'OMNI_DESKTOP_LEGACY_RENDERER' },
      security: { fullLegacyIpcExposed: true },
    })
  } finally {
    await closeApp(app)
    await web.close()
  }
})

test('shared Web failure stays visible and never silently selects the legacy renderer', async () => {
  const closedWeb = await startWebRenderer()
  const unavailableOrigin = closedWeb.origin
  await closedWeb.close()
  let app: ElectronApplication | undefined
  try {
    app = await electron.launch({
      args: [appRoot],
      env: {
        ...process.env,
        OMNI_WEB_ORIGIN: unavailableOrigin,
        OMNI_DESKTOP_LEGACY_RENDERER: '0',
      },
      timeout: 30000,
    })
    const window = await app.firstWindow()
    await window.waitForTimeout(500)
    expect(window.url()).toBe('chrome-error://chromewebdata/')
    expect(app.windows()).toHaveLength(1)
    expect(window.url()).not.toContain('5173')
    expect(await window.locator('[data-business-renderer]').count()).toBe(0)
  } finally {
    await closeApp(app)
  }
})
