#!/usr/bin/env node
// 在 dist-main 和 dist-preload 各写一个 package.json {"type":"commonjs"}
// 让 Node 把这俩目录下的 .js 当 CJS 解析（覆盖根 package.json 的 type:module）
const fs = require('fs')
const path = require('path')

const targets = ['dist-main', 'dist-preload']
for (const t of targets) {
  const dir = path.resolve(__dirname, '..', t)
  if (!fs.existsSync(dir)) {
    console.warn(`[write-cjs-marker] ${t} not built yet, skip`)
    continue
  }
  const pkg = path.join(dir, 'package.json')
  fs.writeFileSync(pkg, JSON.stringify({ type: 'commonjs' }, null, 2) + '\n')
  console.log(`[write-cjs-marker] wrote ${pkg}`)
}
