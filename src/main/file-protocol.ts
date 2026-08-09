// src/main/file-protocol.ts
//
// 全量多模态·渲染验证 (2026-06-08): renderer 要内联渲染 file:// 本地文件 (上传的
// 竞品图/CSV、出片落到宿主的产物). 但 webSecurity=true (默认, 不能整个关) + dev 模式
// renderer 跑在 http://localhost:5173 origin → <img src="file://..."> 跨源被拦.
//
// 方案: 注册自定义 scheme `omni-file://` (标准+安全+流式), 只放行白名单目录下的文件
// (上传目录 + 可选的额外只读目录). renderer 收到的 file:// url 经 toRendererUrl()
// 改写成 omni-file://<urlencoded-abs-path>. data:/http(s) 不动 (本来就能渲染).
//
// 白名单防目录穿越: 解析出的真实路径必须落在某个 allowed root 下, 否则 404.
import { protocol, net } from 'electron'
import path from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'

export const OMNI_FILE_SCHEME = 'omni-file'

/** 白名单根目录 (绝对路径, 规范化). renderer 只能读这些目录下的文件. */
function allowedRoots(): string[] {
  const roots: string[] = []
  // 上传目录 (chat:upload_file 落点)
  const uploadBase = process.env.OMNI_UPLOAD_BASE || path.join(os.homedir(), '.omni-desktop', 'uploads')
  roots.push(uploadBase)
  // 额外只读目录 (出片产物若落宿主盘, 用 env 配; 默认不开)
  const extra = process.env.OMNI_MEDIA_DIRS
  if (extra) {
    for (const d of extra.split(path.delimiter)) {
      if (d.trim()) roots.push(d.trim())
    }
  }
  return roots.map((r) => path.resolve(r))
}

/** 必须在 app ready 之前调: 把 omni-file 注册成 privileged scheme (standard + secure + stream). */
export function registerOmniFileSchemePrivilege(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: OMNI_FILE_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: false },
    },
  ])
}

/** app ready 之后调: 装 omni-file:// 的 handler (白名单 + 防穿越). */
export function registerOmniFileProtocol(): void {
  protocol.handle(OMNI_FILE_SCHEME, async (request) => {
    try {
      // omni-file://x/<urlencoded-abs-path>  → host 段无意义, pathname 是真路径
      const u = new URL(request.url)
      // pathname 形如 /C:/Users/.../a.png (前导 / 要去掉, decode)
      let p = decodeURIComponent(u.pathname)
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) p = p.slice(1)
      const abs = path.resolve(p)
      const roots = allowedRoots()
      const ok = roots.some((root) => abs === root || abs.startsWith(root + path.sep))
      if (!ok) {
        return new Response('forbidden', { status: 403 })
      }
      return await net.fetch(pathToFileURL(abs).toString())
    } catch (e) {
      return new Response(`bad_request: ${(e as Error).message}`, { status: 400 })
    }
  })
}

/**
 * 把一个附件 url 改写成 renderer 能直接渲染的形态:
 *   - file://<abs> / 裸盘符路径 → omni-file://local/<urlencoded-abs-path>
 *   - data: / http(s): / omni-file: → 原样
 * 只在 main 侧调 (附件抽取后), renderer 拿到的就是可渲染 url.
 */
export function toRendererUrl(url: string): string {
  if (!url) return url
  if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) return url
  if (url.startsWith(OMNI_FILE_SCHEME + '://')) return url
  let abs: string
  if (url.startsWith('file://')) {
    try {
      const u = new URL(url)
      let p = decodeURIComponent(u.pathname)
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) p = p.slice(1)
      abs = path.resolve(p)
    } catch {
      return url
    }
  } else if (path.isAbsolute(url)) {
    abs = path.resolve(url)
  } else {
    return url
  }
  // host 段固定 'local', 真路径放 pathname (每段 encode)
  const encoded = abs.split(/[\\/]/).map(encodeURIComponent).join('/')
  return `${OMNI_FILE_SCHEME}://local/${encoded}`
}

/** 把 file:// url 解成宿主绝对路径 (送 claude 用自己的 Read 工具读). 失败返 null. */
export function fileUrlToHostPath(url: string): string | null {
  if (!url) return null
  if (url.startsWith('file://')) {
    try {
      const u = new URL(url)
      let p = decodeURIComponent(u.pathname)
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) p = p.slice(1)
      return path.normalize(p)
    } catch {
      return null
    }
  }
  if (url.startsWith(OMNI_FILE_SCHEME + '://')) {
    try {
      const u = new URL(url)
      let p = decodeURIComponent(u.pathname)
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) p = p.slice(1)
      return path.normalize(p)
    } catch {
      return null
    }
  }
  if (path.isAbsolute(url)) return path.normalize(url)
  return null
}
