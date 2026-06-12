import { useEffect, useState } from 'react'
import { X, CheckCircle2, AlertCircle, FolderOpen, Cpu } from 'lucide-react'
import type { AppSettings, ClaudeEffortLevel } from '@shared/types'
import { ToolModelsModal } from './ToolModelsModal'
import { cn } from '@/lib/cn'

interface Props {
  open: boolean
  onClose: () => void
}

// 主大脑模型预设 (2026-06-12 实查 claude --help: --model 收别名或全名)。
// '' = 默认 (跟随订阅 / 终端 /model 设置), '__custom__' = 手填逃生口。
const MODEL_PRESETS = [
  'claude-fable-5',
  'claude-opus-4-8',
  'claude-sonnet-4-6',
  'claude-haiku-4-5-20251001',
]
// claude --help 实查的 5 档 effort
const EFFORT_LEVELS: ClaudeEffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']

export function SettingsPanel({ open, onClose }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [detected, setDetected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // 主大脑模型下拉选了「✏️ 自定义」但还没填值时也要保持输入框展开
  const [customModelMode, setCustomModelMode] = useState(false)
  // 工具模型配置面板 (2026-06-12)
  const [toolModelsOpen, setToolModelsOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    window.api.getSettings().then((s) => {
      setSettings(s)
      setCustomModelMode(!!s.claudeModel && !MODEL_PRESETS.includes(s.claudeModel))
    })
    window.api.detectClaude().then(setDetected)
  }, [open])

  if (!open || !settings) return null

  const save = async (patch: Partial<AppSettings>) => {
    setSaving(true)
    try {
      const s = await window.api.updateSettings(patch)
      setSettings(s)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-6" onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-2xl bg-gemini-card border border-gemini shadow-2xl max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-gemini flex items-center justify-between sticky top-0 bg-gemini-card">
          <h2 className="text-lg font-semibold text-gemini">设置</h2>
          <button onClick={onClose} className="text-gemini-soft hover:text-gemini">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-6">
          <section>
            <label className="block text-sm font-medium text-gemini mb-2">Claude CLI 路径</label>
            <input
              value={settings.claudeCliPath || ''}
              onChange={(e) => setSettings({ ...settings, claudeCliPath: e.target.value || null })}
              onBlur={() => save({ claudeCliPath: settings.claudeCliPath })}
              placeholder="留空自动 detect"
              className="w-full px-3 py-2 text-sm rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
            />
            {detected ? (
              <div className="mt-2 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3 h-3" />
                自动 detect 到: {detected}
              </div>
            ) : (
              <div className="mt-2 text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <AlertCircle className="w-3 h-3" />
                没自动 detect 到 claude CLI，请手填绝对路径
              </div>
            )}
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">全局快捷键</label>
            <input
              value={settings.globalShortcut}
              onChange={(e) => setSettings({ ...settings, globalShortcut: e.target.value })}
              onBlur={() => save({ globalShortcut: settings.globalShortcut })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini font-mono"
            />
            <div className="mt-1 text-xs text-gemini-weak">
              格式：CommandOrControl+Shift+Space / CommandOrControl+Alt+A 等
            </div>
          </section>

          <section className="flex items-center justify-between">
            <label className="text-sm font-medium text-gemini">开机自启</label>
            <button
              onClick={() => save({ autoStart: !settings.autoStart })}
              className={cn(
                'w-10 h-6 rounded-full relative transition-colors',
                settings.autoStart ? 'bg-indigo-500' : 'bg-slate-300 dark:bg-slate-700',
              )}
            >
              <div
                className={cn(
                  'absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform',
                  settings.autoStart ? 'left-[18px]' : 'left-0.5',
                )}
              />
            </button>
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">主题</label>
            <div className="flex gap-2">
              {(['light', 'dark', 'system'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => save({ theme: t })}
                  className={cn(
                    'flex-1 px-3 py-1.5 text-xs rounded-lg border transition-colors',
                    settings.theme === t
                      ? 'bg-indigo-500 text-white border-indigo-500'
                      : 'bg-gemini border-gemini text-gemini hover:bg-gemini-soft',
                  )}
                >
                  {t === 'light' ? '浅色' : t === 'dark' ? '深色' : '跟系统'}
                </button>
              ))}
            </div>
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">🧠 主大脑（claude 对话模型）</label>
            <div className="space-y-2">
              <select
                value={customModelMode ? '__custom__' : (settings.claudeModel || '')}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === '__custom__') {
                    setCustomModelMode(true)
                    return
                  }
                  setCustomModelMode(false)
                  setSettings({ ...settings, claudeModel: v || null })
                  save({ claudeModel: v || null })
                }}
                className="w-full px-3 py-2 text-sm rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              >
                <option value="">默认（跟随订阅）</option>
                {MODEL_PRESETS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
                <option value="__custom__">✏️ 自定义…</option>
              </select>
              {customModelMode && (
                <input
                  value={settings.claudeModel || ''}
                  onChange={(e) => setSettings({ ...settings, claudeModel: e.target.value || null })}
                  onBlur={() => save({ claudeModel: settings.claudeModel?.trim() || null })}
                  placeholder="模型全名或别名，如 claude-fable-5 / fable / opus"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
                />
              )}
              <div>
                <div className="text-xs text-gemini-soft mb-1.5">思考力度（effort）</div>
                <div className="flex gap-1.5 flex-wrap">
                  {([null, ...EFFORT_LEVELS] as (ClaudeEffortLevel | null)[]).map((lvl) => (
                    <button
                      key={lvl || 'default'}
                      onClick={() => {
                        setSettings({ ...settings, claudeEffort: lvl })
                        save({ claudeEffort: lvl })
                      }}
                      className={cn(
                        'px-2.5 py-1.5 text-xs rounded-lg border transition-colors',
                        (settings.claudeEffort || null) === lvl
                          ? 'bg-indigo-500 text-white border-indigo-500'
                          : 'bg-gemini border-gemini text-gemini hover:bg-gemini-soft',
                      )}
                    >
                      {lvl || '默认'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-xs text-gemini-weak">
                下一个新会话（下一条消息 spawn）生效，正在跑的任务不受影响。模型/effort 都映射
                claude CLI 的 --model / --effort（effort 档位：low / medium / high / xhigh / max）。
              </div>
            </div>
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">工具内部模型</label>
            <button
              onClick={() => setToolModelsOpen(true)}
              className="w-full px-3 py-2 text-sm rounded-lg bg-gemini border border-gemini hover:bg-gemini-soft text-gemini inline-flex items-center justify-center gap-2"
            >
              <Cpu className="w-4 h-4" />
              ⚙️ 工具模型配置…
            </button>
            <div className="mt-1 text-xs text-gemini-weak">
              卖点 / 圈包 / 经营分析等工具内部调用的大模型（保存即热生效）；跟上面主大脑互不影响。
            </div>
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">显示名字（Welcome 屏用）</label>
            <input
              value={settings.username}
              onChange={(e) => setSettings({ ...settings, username: e.target.value })}
              onBlur={() => save({ username: settings.username })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
            />
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">新对话默认目录（claude code 跑这）</label>
            <div className="flex gap-2">
              <input
                value={settings.defaultProjectDir}
                onChange={(e) => setSettings({ ...settings, defaultProjectDir: e.target.value })}
                onBlur={() => save({ defaultProjectDir: settings.defaultProjectDir })}
                placeholder="E:\agent\omni"
                className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
              <button
                onClick={async () => {
                  const dir = await window.api.pickDirectory(settings.defaultProjectDir)
                  if (dir) {
                    setSettings({ ...settings, defaultProjectDir: dir })
                    save({ defaultProjectDir: dir })
                  }
                }}
                className="shrink-0 px-3 py-2 text-xs rounded-lg bg-indigo-500 text-white hover:opacity-90 inline-flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                选择
              </button>
            </div>
            <div className="mt-1 text-xs text-gemini-weak">
              默认 E:\agent\omni — 这是关键：cwd 落 omni 才能拿到 .claude/skills/ 下 11 个业务 skill
              （cost-luru / sku-pipeline / product-analysis 等）。用户级 ~/.claude/skills/ 55 个公共 skill
              跟 cwd 无关永远可用。
            </div>
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">omni 服务启停脚本（高级）</label>
            <div className="space-y-2">
              <input
                value={settings.omniStartScript}
                onChange={(e) => setSettings({ ...settings, omniStartScript: e.target.value })}
                onBlur={() => save({ omniStartScript: settings.omniStartScript })}
                placeholder="启动 omni.bat 绝对路径"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
              <input
                value={settings.omniStopScript}
                onChange={(e) => setSettings({ ...settings, omniStopScript: e.target.value })}
                onBlur={() => save({ omniStopScript: settings.omniStopScript })}
                placeholder="关闭 omni.bat 绝对路径"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
            </div>
          </section>

          <section>
            <label className="block text-sm font-medium text-gemini mb-2">后端连接（高级）</label>
            <div className="space-y-2">
              <input
                value={settings.omniKeUrl}
                onChange={(e) => setSettings({ ...settings, omniKeUrl: e.target.value })}
                onBlur={() => save({ omniKeUrl: settings.omniKeUrl })}
                placeholder="omni KE URL"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
              <input
                value={settings.omniPgUrl}
                onChange={(e) => setSettings({ ...settings, omniPgUrl: e.target.value })}
                onBlur={() => save({ omniPgUrl: settings.omniPgUrl })}
                placeholder="omni PG URL"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
              <input
                value={settings.omniRedisUrl}
                onChange={(e) => setSettings({ ...settings, omniRedisUrl: e.target.value })}
                onBlur={() => save({ omniRedisUrl: settings.omniRedisUrl })}
                placeholder="omni Redis URL"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-gemini border border-gemini focus:outline-none focus:border-indigo-300 text-gemini"
              />
            </div>
          </section>

          {saving && (
            <div className="text-xs text-gemini-weak text-center">保存中...</div>
          )}
        </div>
      </div>
      {/* 工具模型配置面板: 作为 overlay 的兄弟节点渲染在同一 fixed 层上方
          (嵌进 overlay 里点击会冒泡到 onClose 把设置面板一起关掉) */}
      <div onClick={(e) => e.stopPropagation()}>
        <ToolModelsModal open={toolModelsOpen} onClose={() => setToolModelsOpen(false)} />
      </div>
    </div>
  )
}
