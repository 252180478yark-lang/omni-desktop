# Build Assets

App icons + installer assets。

- `icon.ico` — Windows app icon (256×256+ multi-size)
- `icon.icns` — macOS app icon (待添加)
- `icon.png` — Linux fallback (512×512)（待添加）

## TODO

当前 `icon.ico` 是占位（从某处复制）。正式 release 前替换为：
1. 用 Figma / Sketch 设计 omni logo（参考 `src/renderer/components/Logo.tsx` 几何形）
2. 导出 multi-size ico (256/128/64/32/16) + icns + png
3. 替换 `build/icon.ico` / 加 `build/icon.icns` 和 `build/icon.png`

工具推荐：
- https://cloudconvert.com/svg-to-ico
- https://www.icoconverter.com/
