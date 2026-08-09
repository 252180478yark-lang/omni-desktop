import { describe, it, expect } from 'vitest'
import { extractAttachmentsFromContent } from '@/main/extract-attachments'

// content 是 tool_result 序列化 JSON 串. 这里直接传 JSON.stringify 后的对象.
const J = (o: unknown) => extractAttachmentsFromContent(JSON.stringify(o))

describe('extract-attachments · 媒体 (回归, 不能因加表格而退化)', () => {
  it('generate_image: result.images[].url → image', () => {
    const a = J({ ok: true, result: { images: [{ prompt: 'p', url: 'http://x/a.png' }] } })
    expect(a.filter((x) => x.type === 'image').map((x) => x.url)).toEqual(['http://x/a.png'])
  })

  it('generate_video: result.segments[].video_url → video', () => {
    const a = J({ result: { segments: [{ prompt: 'p', video_url: 'http://x/v.mp4' }] } })
    expect(a.filter((x) => x.type === 'video').map((x) => x.url)).toEqual(['http://x/v.mp4'])
  })

  it('realman 顶层 avatar_image_url → image', () => {
    const a = J({ ok: true, avatar_image_url: 'http://x/avatar.png' })
    expect(a.some((x) => x.type === 'image' && x.url === 'http://x/avatar.png')).toBe(true)
  })
})

describe('extract-attachments · 数据表格化 (新)', () => {
  it('query_metric_trend: result.series[] → table', () => {
    const a = J({
      ok: true,
      result: { markdown: '近28天', series: [{ date: '2026-06-01', value: 12 }, { date: '2026-06-02', value: 15 }] },
    })
    const tbl = a.find((x) => x.type === 'table')
    expect(tbl).toBeTruthy()
    expect((tbl!.data as unknown[]).length).toBe(2)
    expect(tbl!.label).toBe('指标序列')
    // markdown 正文也保留 (skim 表格 + 读详情两用)
    expect(a.some((x) => x.type === 'markdown')).toBe(true)
  })

  it('explain_anomaly: 顶层 recent_series → table', () => {
    const a = J({ ok: true, recent_series: [{ date: 'd', value: 1 }], baseline: { mean: 1 } })
    expect(a.some((x) => x.type === 'table' && x.label === '近期序列')).toBe(true)
  })

  it('query_costs: result.cost_items[] → table', () => {
    const a = J({ result: { cost_items: [{ category: '物流', unit_cost: 5 }] } })
    expect(a.some((x) => x.type === 'table' && x.label === '成本明细')).toBe(true)
  })

  it('list_skus: skus[] → table', () => {
    const a = J({ skus: [{ id: 'SKU-1', name: 'x' }, { id: 'SKU-2', name: 'y' }] })
    expect(a.some((x) => x.type === 'table' && x.label === 'SKU 列表')).toBe(true)
  })

  it('competitor_search: items[] → 主图(image) + 榜单(table) 双产出', () => {
    const a = J({
      result: {
        items: [
          { rank: 1, title: '有机酱油A', price: 39, main_image_url: 'http://x/a.jpg' },
          { rank: 2, title: '有机酱油B', price: 45, main_image_url: 'http://x/b.jpg' },
        ],
      },
    })
    const imgs = a.filter((x) => x.type === 'image').map((x) => x.url)
    expect(imgs).toEqual(['http://x/a.jpg', 'http://x/b.jpg'])
    expect(a.some((x) => x.type === 'table' && x.label === '清单')).toBe(true)
  })

  it('空数组 / 非对象数组 不产表格', () => {
    expect(J({ result: { items: [] } }).some((x) => x.type === 'table')).toBe(false)
    expect(J({ result: { series: [1, 2, 3] } }).some((x) => x.type === 'table')).toBe(false)
  })

  it('媒体数组 (images/segments/results) 不会被误当表格', () => {
    const a = J({ result: { images: [{ url: 'http://x/a.png', prompt: 'p' }] } })
    expect(a.some((x) => x.type === 'table')).toBe(false)
  })

  it('table 不被去重逻辑误并 (两个不同表格都在)', () => {
    const a = J({ skus: [{ id: 1 }], result: { cost_items: [{ c: 1 }, { c: 2 }] } })
    const tables = a.filter((x) => x.type === 'table')
    expect(tables.length).toBe(2)
  })
})
