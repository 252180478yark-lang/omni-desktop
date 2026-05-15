import { test, expect, _electron as electron } from '@playwright/test'
import path from 'node:path'

test('omni-desktop launches and shows welcome screen', async () => {
  const app = await electron.launch({
    args: [path.join(__dirname, '../..')],
    timeout: 30000,
  })
  const window = await app.firstWindow()
  await window.waitForSelector('text=/早上好|中午好|下午好|晚上好|你好|熬夜呢/', { timeout: 30000 })
  await expect(window.locator('text=/今天想跟 omni 聊点啥/')).toBeVisible()
  await app.close()
})

test('omni-desktop can open settings panel', async () => {
  const app = await electron.launch({ args: [path.join(__dirname, '../..')], timeout: 30000 })
  const window = await app.firstWindow()
  await window.waitForSelector('aside', { timeout: 30000 })
  await window.locator('aside').hover()
  await window.locator('button[title="设置"]').click()
  await expect(window.locator('text=设置').first()).toBeVisible()
  await app.close()
})
