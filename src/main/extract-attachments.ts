// src/main/extract-attachments.ts
//
// 全量多模态·输出侧 (2026-06-08): 从 tool_result.content (序列化 JSON 串) 抽出
// 可内联渲染的多模态附件 (图/视频). 单一实现, ipc-handler (流式) + history-reader
// (历史重放) 都 import 这个, 禁漂移.
//
// 背景: omni 出片工具的真实返回**不是**顶层 image_url(s)/video_url(s), 而是嵌在
// result.* 里 (实测见 docs / media.py / realman.py). 这里把真实字段逐个映射:
//   - generate_image          → result.images[].url
//   - generate_storyboard_images / generate_character_sheets → result.results[].file_url
//                                (storyboard 还有 last_frame_url)
//   - generate_video / generate_video_segments → result.segments[].video_url
//                                或 result.results[].video_url
//   - generate_image_compare  → result.by_model[].images[] (纯 url 字符串数组)
//   - realman_*               → 顶层 video_url / avatar_image_url
//   - 兼容保留旧的顶层 image_url(s)/video_url(s) + markdown/script_md
//
// url 三种形态都能直接喂 <img>/<video> src: data:URI / http(s) hub url /
// file:// 上传 (file:// 由 file-protocol.ts 改写成 omni-file:// 放行).
import type { ChatAttachment } from '@shared/types'

/** 收一个可能是 string | {url|image_url|file_url|video_url|b64_json} 的值 → push 进 out */
function pushUrlLike(out: ChatAttachment[], val: unknown, type: 'image' | 'video', label?: string): void {
  if (typeof val === 'string') {
    const u = val.trim()
    if (u) out.push({ type, url: u, label })
    return
  }
  if (Array.isArray(val)) {
    for (const v of val) pushUrlLike(out, v, type, label)
    return
  }
  if (typeof val === 'object' && val !== null) {
    const o = val as Record<string, unknown>
    // 候选字段按优先级 (b64_json 需补 data: 前缀)
    const direct = o.url ?? o.image_url ?? o.file_url ?? o.video_url
    if (typeof direct === 'string' && direct.trim()) {
      out.push({ type, url: direct.trim(), label })
      return
    }
    const b64 = o.b64_json
    if (typeof b64 === 'string' && b64.trim()) {
      const u = b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`
      out.push({ type, url: u, label })
    }
  }
}

// 结构化数据 → 表格附件 (2026-06-09 全量多模态·数据侧): 数据/分析工具早就返回结构化
// 数组 (series/items/skus/cost_items/...), 但以前只抽图/视频/markdown, 这些数组只能靠
// 大段 markdown 文本看. 这里按**白名单展示字段**把"对象数组"抽成 table 附件 (data 直接
// 喂 JsonAttachment 自动表格化), 后端零改动, 降低老板阅读成本.
// 白名单刻意**不含** images/segments/results/by_model (那些是媒体数组, 上面已抽成图/视频).
const TABLE_FIELDS: Record<string, string> = {
  series: '指标序列',
  recent_series: '近期序列',
  skus: 'SKU 列表',
  bugs: 'Bug 列表',
  proposals: '改进提议',
  cost_items: '成本明细',
  assets: '素材榜单',
  products: '竞品列表',
  items: '清单',
  records: '记录',
  rows: '数据',
}

/** 是不是"对象数组"(每项都是纯对象, 非 null/数组) → 能表格化 */
function isPlainObjectArray(v: unknown): v is Record<string, unknown>[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.every((e) => typeof e === 'object' && e !== null && !Array.isArray(e))
  )
}

/** 从一层 record 按白名单抽展示用 table 附件 (seen 防同一数组被顶层+result 重复抽) */
function extractTables(rec: Record<string, unknown>, out: ChatAttachment[], seen: Set<unknown>): void {
  for (const [field, label] of Object.entries(TABLE_FIELDS)) {
    const v = rec[field]
    if (isPlainObjectArray(v) && !seen.has(v)) {
      seen.add(v)
      out.push({ type: 'table', data: v, label })
    }
  }
}

/**
 * 从一个 tool 返回对象 (已 JSON.parse) 里抽附件. 会同时看顶层和 result.* 两层
 * (omni 工具习惯把真产物放 result 里, 顶层只放 ok/trace).
 */
function extractFromObject(obj: Record<string, unknown>): ChatAttachment[] {
  const out: ChatAttachment[] = []
  const seenArrays = new Set<unknown>()

  // --- 顶层旧契约 (兼容保留) + realman 顶层 video_url / avatar_image_url ---
  if ('image_url' in obj) pushUrlLike(out, obj.image_url, 'image')
  if ('image_urls' in obj) pushUrlLike(out, obj.image_urls, 'image')
  if ('avatar_image_url' in obj) pushUrlLike(out, obj.avatar_image_url, 'image')
  if ('video_url' in obj) pushUrlLike(out, obj.video_url, 'video')
  if ('video_urls' in obj) pushUrlLike(out, obj.video_urls, 'video')
  if ('urls' in obj) pushUrlLike(out, obj.urls, 'image') // generate_image 顶层 urls (少见)
  if ('markdown' in obj && typeof obj.markdown === 'string') {
    out.push({ type: 'markdown', markdown: obj.markdown })
  }
  if ('script_md' in obj && typeof obj.script_md === 'string') {
    out.push({ type: 'markdown', markdown: obj.script_md })
  }

  // --- result.* (omni 出片工具真实落点) ---
  const result = obj.result
  if (typeof result === 'object' && result !== null) {
    const r = result as Record<string, unknown>

    // generate_image: result.images[] = [{prompt, url} | {prompt, error}]
    if (Array.isArray(r.images)) {
      for (const img of r.images) {
        if (typeof img === 'object' && img !== null) {
          const im = img as Record<string, unknown>
          const label = typeof im.prompt === 'string' ? im.prompt.slice(0, 60) : undefined
          pushUrlLike(out, im, 'image', label)
        } else {
          pushUrlLike(out, img, 'image')
        }
      }
    }

    // generate_video: result.segments[] = [{prompt, video_url, duration} | {prompt, error}]
    if (Array.isArray(r.segments)) {
      for (const seg of r.segments) {
        if (typeof seg === 'object' && seg !== null) {
          const sg = seg as Record<string, unknown>
          const label = typeof sg.prompt === 'string' ? sg.prompt.slice(0, 60) : undefined
          if (typeof sg.video_url === 'string') pushUrlLike(out, sg.video_url, 'video', label)
        }
      }
    }

    // storyboard / character_sheets / video_segments: result.results[] =
    //   [{file_url, last_frame_url?} | {video_url} | {error}]
    if (Array.isArray(r.results)) {
      for (const item of r.results) {
        if (typeof item !== 'object' || item === null) continue
        const it = item as Record<string, unknown>
        const sceneNo = it.scene_no
        const label = typeof sceneNo === 'number' ? `分镜 ${sceneNo}` : undefined
        // 图: file_url (character_sheet / image_first) + last_frame_url (image_last)
        // 视频条目走 video_url; 图条目走 file_url, 两者互不重叠
        if (typeof it.file_url === 'string') {
          pushUrlLike(out, it.file_url, 'image', label)
        }
        if (typeof it.last_frame_url === 'string') {
          pushUrlLike(out, it.last_frame_url, 'image', label ? `${label} 尾帧` : '尾帧')
        }
        if (typeof it.video_url === 'string') {
          pushUrlLike(out, it.video_url, 'video', label)
        }
      }
    }

    // generate_image_compare: result.by_model[] = [{model, images:[url], error?}]
    if (Array.isArray(r.by_model)) {
      for (const m of r.by_model) {
        if (typeof m !== 'object' || m === null) continue
        const mm = m as Record<string, unknown>
        const label = typeof mm.model === 'string' ? mm.model : undefined
        if (Array.isArray(mm.images)) pushUrlLike(out, mm.images, 'image', label)
      }
    }

    // competitor_search: result.items[].main_image_url → 商品主图 (榜单可视化, 不止看文字)
    if (Array.isArray(r.items)) {
      for (const it of r.items) {
        if (typeof it === 'object' && it !== null) {
          const o = it as Record<string, unknown>
          if (typeof o.main_image_url === 'string' && o.main_image_url.trim()) {
            const label = typeof o.title === 'string' ? o.title.slice(0, 40) : undefined
            pushUrlLike(out, o.main_image_url, 'image', label)
          }
        }
      }
    }

    // result 自身顶层也兜一层 (brief_md 等)
    if (typeof r.markdown === 'string') out.push({ type: 'markdown', markdown: r.markdown })
    if (typeof r.brief_md === 'string') out.push({ type: 'markdown', markdown: r.brief_md })
    if (typeof r.video_url === 'string') pushUrlLike(out, r.video_url, 'video')

    // 结构化数组 → table 附件 (result.* 层)
    extractTables(r, out, seenArrays)
  }

  // 结构化数组 → table 附件 (顶层层, 如 explain_anomaly 的 recent_series 挂顶层)
  extractTables(obj, out, seenArrays)

  // 去重 (同 url 多源命中, 比如顶层 + result 都抓到; table/json 无 url, 用 label+长度区分)
  const seen = new Set<string>()
  return out.filter((a) => {
    const key =
      a.type === 'table' || a.type === 'json'
        ? `${a.type}:${a.label || ''}:${Array.isArray(a.data) ? a.data.length : 'o'}`
        : `${a.type}:${a.url || a.markdown || ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * 从 tool_result.content (字符串) 抽附件. content 可能是:
 *  - 序列化的 tool 返回 JSON 串 (最常见)
 *  - claude content block 数组 [{type:'text', text:'<json>'}] (MCP 框架包装)
 *  - 非 JSON 文本 (返 [])
 */
export function extractAttachmentsFromContent(content: unknown): ChatAttachment[] {
  // content 本身可能是 block 数组 (历史 jsonl 的 tool_result.content 形态之一)
  if (Array.isArray(content)) {
    const out: ChatAttachment[] = []
    for (const block of content) {
      if (typeof block === 'object' && block !== null) {
        const b = block as Record<string, unknown>
        if (typeof b.text === 'string') out.push(...extractAttachmentsFromContent(b.text))
      } else if (typeof block === 'string') {
        out.push(...extractAttachmentsFromContent(block))
      }
    }
    return out
  }

  if (typeof content !== 'string') return []
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return []
  }
  if (typeof parsed !== 'object' || parsed === null) return []
  if (Array.isArray(parsed)) return extractAttachmentsFromContent(parsed)
  return extractFromObject(parsed as Record<string, unknown>)
}
