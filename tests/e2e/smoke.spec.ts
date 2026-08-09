import { createServer, type Server } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test, expect, _electron as electron } from '@playwright/test'

const appRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')

async function startWebRenderer(): Promise<{ origin: string; close: () => Promise<void> }> {
  const server: Server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end('<!doctype html><main data-business-renderer="shared-web">Omni Workspace</main>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('failed to bind test Web renderer')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
  }
}

test('omni-desktop starts the shared workspace renderer', async () => {
  const web = await startWebRenderer()
  const app = await electron.launch({
    args: [appRoot],
    env: { ...process.env, OMNI_WEB_ORIGIN: web.origin, OMNI_DESKTOP_LEGACY_RENDERER: '0' },
    timeout: 30000,
  })
  try {
    const window = await app.firstWindow()
    await expect(window.locator('[data-business-renderer="shared-web"]')).toBeVisible()
    expect(new URL(window.url()).pathname).toBe('/workspace')
  } finally {
    await app.close()
    await web.close()
  }
})
