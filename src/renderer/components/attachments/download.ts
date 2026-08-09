// src/renderer/components/attachments/download.ts
//
// 全量多模态: 内联图/视频"下载"按钮统一入口. 把 url + 建议名交给 main
// (downloadMedia IPC) 弹原生保存框落盘. main 侧统一处理 omni-file:// / data: /
// http(s) 三态 (renderer 跨源拿不到 blob). 失败/取消静默 (顶多 console).

/** 从 label/alt 推一个稍微像样的文件名 (没有就让 main 兜底). */
function guessName(label?: string): string | undefined {
  if (!label) return undefined
  // 去掉路径分隔/非法字符, 截断
  const cleaned = label.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 80)
  return cleaned || undefined
}

export async function downloadAttachment(url: string | undefined, label?: string): Promise<void> {
  if (!url) return
  try {
    const r = await window.api.downloadMedia({ url, suggested_name: guessName(label) })
    if (!r.ok && r.error) {
      // eslint-disable-next-line no-console
      console.warn('[download] failed:', r.error)
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[download] ipc error:', (e as Error).message)
  }
}
