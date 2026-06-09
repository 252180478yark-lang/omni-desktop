import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  test: {
    environment: 'node',
    // e2e 走 playwright (npm run test:e2e), 别让 vitest 收它否则 test() 报错
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**', 'dist-main/**'],
  },
})
