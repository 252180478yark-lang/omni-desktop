import { useEffect, useState } from 'react'
import { X, CheckCircle2, AlertCircle, FolderOpen } from 'lucide-react'
import type { AppSettings } from '@shared/types'
import { cn } from '@/lib/cn'

interface Props {
  open: boolean
  onClose: () => void
}

export function SettingsPanel({ open, onClose }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [detected, setDetected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    window.api.getSettings().then(setSettings)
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
    </div>
  )
}
