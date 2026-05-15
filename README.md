# omni-desktop

omni agent chat 桌面 app（Electron + Gemini 风 UI）。

## 前置依赖

- 本机装 [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code)
- omni 后端 docker stack 在跑（参考 omni-vibe README）

## 开发

```bash
npm install
npm run dev
```

## 打包

```bash
npm run pack:win    # Windows NSIS 安装器
npm run pack:mac    # Mac DMG
```

## 架构

详见 `docs/architecture.md`（暂未写）。
