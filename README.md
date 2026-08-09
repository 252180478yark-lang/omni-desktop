# omni-desktop

omni 工作台桌面 Host（Electron），是 [omni-vibe](https://github.com/252180478yark-lang/omni) 统一 Web 工作台的本机入口。

## 截图

(后续补)

## 装机前置

1. **本机装 Claude Code CLI**：[官方文档](https://docs.anthropic.com/en/docs/claude-code)
   - 装完 `claude --version` 能跑
   - 已用 Max 订阅登录 (`claude login`)
2. **omni 后端在跑**：参考 omni-vibe 项目 `dev-start.ps1` 或 `docker compose up -d`
   - postgres:5432 / knowledge-engine:8002 / redis:6379

## 装机

### Windows

下载 `omni Setup x.y.z.exe`（从 `release/` 或 GitHub release）→ 双击 → 装到默认路径 / 自定义路径都行 → 完成。

桌面 + 开始菜单有 omni 快捷方式。

### Mac

下载 `omni-x.y.z.dmg` → 拖 omni.app 到 Applications。

第一次打开提示"未签名"：右键 → 打开 → 仍要打开。

## 用法

### 启动

- 双击桌面快捷方式 / 应用列表
- 装完默认自启（可在 settings 关）
- 全局快捷键 `Ctrl+Shift+Space`（默认）随时召出 / 隐藏窗口
- tray 右键 → 退出

### 首次配置

1. 第一次打开 → settings 面板（侧栏底部齿轮图标）
2. **Claude CLI 路径**：通常自动 detect。检测失败时手填 `claude.cmd` 绝对路径
3. **后端 URL**：默认 `localhost`。omni 装在别处改成对应 host
4. **主题 / 用户名 / 全局快捷键** 按需

### 使用

- 左侧折叠侧栏（hover 展开）
- 「+ 新对话」开始一段 session
- Welcome 屏点 prompt 卡片或自己打字
- 附件按钮上传图 / 视频 / PDF
- Tool 调用过程实时可见（chip + 多模态附件）
- Human Gate（require_approval）的 tool 触发时对话流弹卡片，点通过 / 驳回

## 开发

### 环境

- Node 20+
- npm 10+
- 本机装好 Claude CLI（dev mode 也要 spawn）

### 跑 dev

```bash
git clone <repo> omni-desktop
cd omni-desktop
npm install
npm run dev
```

默认情况下 Electron 直接加载 `http://localhost:3000/workspace?surface=desktop`，与浏览器共享同一业务 renderer；请先启动 omni Web。改 main/preload 代码后需要重启 Electron。

Desktop 只向共享 Web 暴露 `window.omniDesktop.getCapabilities()`，用于读取版本化 Host 能力清单。旧的 `window.api` 业务 IPC 不会暴露给共享 Web，文件、provider 和可见登录等能力在 Host Bridge 完成探测前保持 `requires_host_bridge`，不会被伪报为可用。

可选环境变量：

- `OMNI_WEB_ORIGIN`：共享 Web 地址，仅接受 loopback origin，默认 `http://localhost:3000`。
- `OMNI_WEB_BUILD_ID`：Web 构建标识；仅用于握手前声明，不会自动把 Host 能力标为可用。
- `OMNI_DESKTOP_LEGACY_RENDERER=1`：故障恢复时显式启用保留的旧 renderer 和旧 IPC。
- `OMNI_LEGACY_RENDERER_URL`：开发态旧 renderer 地址，默认 `http://localhost:5173`。

共享 Web 不可用时会显示真实加载失败，不会静默切回旧界面。需要恢复时退出 Desktop，设置 `OMNI_DESKTOP_LEGACY_RENDERER=1` 后重启；故障解除后移除该变量并重启，即回到统一 Web renderer。旧 renderer 未被物理删除，也没有迁移或改写用户数据。

### 打包

```bash
npm run pack:win    # Win NSIS
npm run pack:mac    # Mac DMG
```

输出在 `release/x.y.z/`。

### 测试

```bash
npm run test:unit
npm run test:e2e
```

## 架构

```
┌─────────────────────────────────────────────┐
│ Electron App (omni-desktop)                 │
│ ┌─────────────────────────────────────────┐ │
│ │ Shared Web Renderer (/workspace)         │ │
│ │ • 与浏览器共享业务 UI、路由和上下文      │ │
│ │ • 只读取版本化 Desktop Host 能力清单      │ │
│ └─────────────────────────────────────────┘ │
│         ↕ Electron IPC                      │
│ ┌─────────────────────────────────────────┐ │
│ │ Main Process (Node)                     │ │
│ │ • 最小 capability manifest bridge       │ │
│ │ • Tray + global shortcut + autostart    │ │
│ │ • 旧 renderer 仅作显式恢复路径           │ │
│ └─────────────────────────────────────────┘ │
└──────────────────┬──────────────────────────┘
                   │ HTTP + MCP
                   ▼
        omni docker stack (不动)
        - omni-postgres :5432
        - omni-knowledge-engine :8002 (MCP server)
        - omni-redis :6379
```

详见 [`docs/architecture.md`](docs/architecture.md)（暂未写）。

## 许可

MIT
