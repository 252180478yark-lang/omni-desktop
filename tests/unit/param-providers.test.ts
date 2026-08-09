import { describe, it, expect } from 'vitest'
import { PARAM_PROVIDERS, SMART_PARAM_EXCLUDE } from '@/renderer/lib/param-providers'
import { TOOL_META, DOMAIN_ORDER } from '@/renderer/lib/tool-meta'
import { SKILL_REGISTRY } from '@/renderer/lib/skill-registry'
import { matchSkills } from '@/renderer/lib/skill-matcher'

// mapOptions 的输入按 2026-06-12 对 KE 真调一次的返回体形状写 (KE 改结构 → 这里先红)

describe('param-providers · mapOptions 字段映射 (真实返回体形状)', () => {
  it('sku_id ← list_skus.skus[]', () => {
    const opts = PARAM_PROVIDERS.sku_id.mapOptions!({
      ok: true,
      skus: [{ id: 'SKU-375753-0001', name: '和田宽特级辣酱油', status: 'active' }],
    })
    expect(opts).toEqual([{ value: 'SKU-375753-0001', label: '和田宽特级辣酱油（SKU-375753-0001）' }])
  })

  it('audience_record_id ← pipeline_list_audience_records.records[]', () => {
    const opts = PARAM_PROVIDERS.audience_record_id.mapOptions!({
      ok: true,
      records: [{ id: 'uuid-1', ordinal: 3, name: '食补护家精算师' }],
    })
    expect(opts).toEqual([{ value: 'uuid-1', label: '#3 食补护家精算师' }])
  })

  it('matrix_run_id / audience_run_id ← runs[] (v{version} {created_at}（{status}）)', () => {
    const body = {
      ok: true,
      runs: [{ id: 'r1', version: 16, status: 'draft', created_at: '2026-05-28T12:57:23.422266Z' }],
    }
    for (const p of ['matrix_run_id', 'audience_run_id'] as const) {
      expect(PARAM_PROVIDERS[p].mapOptions!(body)).toEqual([
        { value: 'r1', label: 'v16 2026-05-28 12:57（draft）' },
      ])
    }
  })

  it('kb_id / kb_ids ← list_kbs.kbs[]; kb_ids 是多选', () => {
    const body = { ok: true, kbs: [{ id: 'k1', name: '巨量云图标签体系', kb_role: 'methodology' }] }
    expect(PARAM_PROVIDERS.kb_id.mapOptions!(body)).toEqual([
      { value: 'k1', label: '巨量云图标签体系（methodology）' },
    ])
    expect(PARAM_PROVIDERS.kb_ids.mapOptions!(body)).toEqual([
      { value: 'k1', label: '巨量云图标签体系（methodology）' },
    ])
    expect(PARAM_PROVIDERS.kb_ids.multi).toBe(true)
    expect(PARAM_PROVIDERS.kb_id.multi).toBeUndefined()
  })

  it('bug_id ← list_bugs.bugs[].title (截 50)', () => {
    const opts = PARAM_PROVIDERS.bug_id.mapOptions!({
      ok: true,
      bugs: [{ id: 'b1', title: 'x'.repeat(80) }],
    })
    expect(opts[0].value).toBe('b1')
    expect(opts[0].label).toBe('x'.repeat(50))
  })

  it('proposal_id ← list_proposals.proposals[].title', () => {
    const opts = PARAM_PROVIDERS.proposal_id.mapOptions!({
      ok: true,
      proposals: [{ id: 'p1', title: '消息级负反馈聚集' }],
    })
    expect(opts).toEqual([{ value: 'p1', label: '消息级负反馈聚集' }])
  })

  it('字段对不上 / 数组缺失 → 返 [] (UI 回退手输, 不抛)', () => {
    for (const name of ['sku_id', 'audience_record_id', 'portrait_id', 'matrix_run_id', 'kb_id', 'bug_id', 'proposal_id']) {
      expect(PARAM_PROVIDERS[name].mapOptions!({ ok: true })).toEqual([])
      expect(PARAM_PROVIDERS[name].mapOptions!({ ok: false, error: 'x' })).toEqual([])
    }
  })

  it('channel / target_model 是静态选项 (不打 KE)', () => {
    expect(PARAM_PROVIDERS.channel.staticOptions!.map((o) => o.value)).toEqual(['douyin', 'tmall', 'jd_pop'])
    expect(PARAM_PROVIDERS.target_model.staticOptions!.map((o) => o.value)).toEqual(['seedance', 'veo', 'jimeng', 'generic'])
    expect(PARAM_PROVIDERS.channel.call).toBeUndefined()
  })
})

describe('param-providers · sku_id 联动 (表单已选才带)', () => {
  it('选了 sku_id → list 调用带 sku_id 过滤', () => {
    const { tool, args } = PARAM_PROVIDERS.audience_record_id.call!({ sku_id: 'SKU-1', extra: 'x' })
    expect(tool).toBe('pipeline_list_audience_records')
    expect(args).toEqual({ sku_id: 'SKU-1', limit: 50 })
  })

  it('没选 sku_id → 不带 (拉最近 N 条)', () => {
    expect(PARAM_PROVIDERS.audience_record_id.call!({}).args).toEqual({ limit: 50 })
    expect(PARAM_PROVIDERS.matrix_run_id.call!({ sku_id: '  ' }).args).toEqual({})
  })

  it('sku_id 自己的下拉永远 status=active', () => {
    expect(PARAM_PROVIDERS.sku_id.call!({ sku_id: 'SKU-1' })).toEqual({
      tool: 'list_skus',
      args: { status: 'active' },
    })
  })
})

describe('param-providers · 同名异义排除', () => {
  it('send_wecom_message.channel 是 webhook 名, 不上渠道下拉', () => {
    expect(SMART_PARAM_EXCLUDE.has('send_wecom_message:channel')).toBe(true)
    expect(SMART_PARAM_EXCLUDE.has('compute_margin:channel')).toBe(false)
  })
})

describe('菜单 v3 · 旧链下架 + 删找卖点', () => {
  it('旧链 3 工具 hidden=true (KE 保留, 菜单/搜索不出现)', () => {
    for (const name of ['generate_brief', 'generate_image', 'generate_video']) {
      expect(TOOL_META[name]?.hidden, name).toBe(true)
    }
    // 新链不受影响
    for (const name of ['generate_storyboard_images', 'generate_video_segments', 'generate_image_compare']) {
      expect(TOOL_META[name]?.hidden, name).toBeUndefined()
    }
  })

  it('DOMAIN_ORDER: 🧩 我的 SOP 插在 ⚙️ 系统与进化 之前', () => {
    const i = DOMAIN_ORDER.indexOf('🧩 我的 SOP')
    expect(i).toBeGreaterThan(-1)
    expect(DOMAIN_ORDER[i + 1]).toBe('⚙️ 系统与进化')
  })

  it('registry 已无 selling-point-finder', () => {
    expect(SKILL_REGISTRY.some((s) => s.id === 'selling-point-finder')).toBe(false)
  })

  it('「找卖点」话术不再被拦截到已删条目 (matcher 不返不存在的 id)', () => {
    const ids = matchSkills('找 SKU-375753-0001 的卖点').map((m) => m.skill.id)
    expect(ids).not.toContain('selling-point-finder')
    for (const m of matchSkills('挖一下产品力有啥好讲的')) {
      expect(SKILL_REGISTRY.some((s) => s.id === m.skill.id)).toBe(true)
    }
  })
})
