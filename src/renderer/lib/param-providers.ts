// ID 类参数「智能下拉」数据源映射 (菜单 v3, 2026-06-12)
//
// SkillToolCenter 的 catalog 自动表单: 已知 ID 类参数名 → 焦点时经 catalog/exec
// 懒调对应 list 工具拉选项 (mapOptions 把返回体翻成 {value,label}), 输入过滤 +
// 「✏️ 手动输入」逃生口 + 刷新钮; 拉失败/返回空 → 回退手输 (SmartParamInput 兜底)。
//
// 字段映射按 2026-06-12 对每个 list 工具真调一次的返回体写死;
// KE 改返回结构 → mapOptions 返 [] → UI 自动回退手输, 不会硬挂。
// 已验证: list_skus(skus[].id/name) / pipeline_list_audience_records(records[].ordinal/name) /
// pipeline_list_matrix_runs + pipeline_list_audience_runs(runs[].version/created_at/status) /
// list_kbs(kbs[].name/kb_role) / list_bugs(bugs[].title) / list_proposals(proposals[].title)。
// pipeline_list_audience_portraits 2026-06-12 已上线并真调验证: 返回
// portraits[].id/version/portrait_preview — 与下方 mapOptions 第一候选字段全中。

export interface ParamOption { value: string; label: string }

export interface ParamProvider {
  /** 静态选项 (channel / target_model) — 有它就不打 KE, UI 不显示刷新钮 */
  staticOptions?: ParamOption[]
  /** 懒加载 exec 调用: 表单当前值 → {tool, args} (sku_id 联动: 表单已选才带) */
  call?: (formValues: Record<string, string>) => { tool: string; args: Record<string, unknown> }
  /** KE 返回体 → 选项; 字段对不上返 [] (UI 回退手输) */
  mapOptions?: (body: Record<string, unknown>) => ParamOption[]
  /** 多选: 点选项在逗号串里 toggle; buildArgs 对 array 类参数按逗号拆回数组 */
  multi?: boolean
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** 取返回体里的数组字段 (没有/不是数组 → []) */
const rows = (body: Record<string, unknown>, key: string): any[] =>
  Array.isArray((body as any)?.[key]) ? ((body as any)[key] as any[]) : []

/** 表单里已选 sku_id 才带上 (联动过滤; 没选 = 不过滤, 拉最近 N 条) */
const withSku = (v: Record<string, string>, extra: Record<string, unknown> = {}): Record<string, unknown> => {
  const sku = (v.sku_id || '').trim()
  return sku ? { sku_id: sku, ...extra } : extra
}

/** created_at ISO → 'YYYY-MM-DD HH:mm' */
const ts = (s: unknown): string => (typeof s === 'string' ? s.slice(0, 16).replace('T', ' ') : '')

/** matrix_runs / audience_runs 共用: runs[] → `v{version} {created_at}（{status}）` */
const runOptions = (body: Record<string, unknown>): ParamOption[] =>
  rows(body, 'runs')
    .filter((r) => r?.id)
    .map((r) => ({
      value: String(r.id),
      label: `v${r.version ?? '?'} ${ts(r.created_at)}${r.status ? `（${r.status}）` : ''}`,
    }))

const kbOptions = (body: Record<string, unknown>): ParamOption[] =>
  rows(body, 'kbs')
    .filter((k) => k?.id)
    .map((k) => ({ value: String(k.id), label: `${k.name || k.id}（${k.kb_role || '?'}）` }))

export const PARAM_PROVIDERS: Record<string, ParamProvider> = {
  sku_id: {
    call: () => ({ tool: 'list_skus', args: { status: 'active' } }),
    mapOptions: (b) =>
      rows(b, 'skus')
        .filter((s) => s?.id)
        .map((s) => ({ value: String(s.id), label: `${s.name || s.id}（${s.id}）` })),
  },
  audience_record_id: {
    call: (v) => ({ tool: 'pipeline_list_audience_records', args: withSku(v, { limit: 50 }) }),
    mapOptions: (b) =>
      rows(b, 'records')
        .filter((r) => r?.id)
        .map((r) => ({ value: String(r.id), label: `#${r.ordinal ?? '?'} ${r.name || r.id}` })),
  },
  // 已验证 (2026-06-12 KE 上线后真调): portraits[].id/version/portrait_preview 命中第一候选;
  // records[]/preview/audience_name 兜底分支保留防 KE 改返回结构
  portrait_id: {
    call: (v) => ({ tool: 'pipeline_list_audience_portraits', args: withSku(v) }),
    mapOptions: (b) => {
      const list = rows(b, 'portraits').length > 0 ? rows(b, 'portraits') : rows(b, 'records')
      return list
        .filter((p) => p?.id)
        .map((p) => ({
          value: String(p.id),
          label: `v${p.version ?? '?'} ${String(p.portrait_preview ?? p.preview ?? p.audience_name ?? '').slice(0, 30)}`,
        }))
    },
  },
  matrix_run_id: {
    call: (v) => ({ tool: 'pipeline_list_matrix_runs', args: withSku(v) }),
    mapOptions: runOptions,
  },
  audience_run_id: {
    call: (v) => ({ tool: 'pipeline_list_audience_runs', args: withSku(v) }),
    mapOptions: runOptions,
  },
  kb_id: {
    call: () => ({ tool: 'list_kbs', args: {} }),
    mapOptions: kbOptions,
  },
  kb_ids: {
    multi: true,
    call: () => ({ tool: 'list_kbs', args: {} }),
    mapOptions: kbOptions,
  },
  bug_id: {
    call: () => ({ tool: 'list_bugs', args: {} }),
    mapOptions: (b) =>
      rows(b, 'bugs')
        .filter((x) => x?.id)
        .map((x) => ({ value: String(x.id), label: String(x.title || x.id).slice(0, 50) })),
  },
  proposal_id: {
    call: () => ({ tool: 'list_proposals', args: {} }),
    mapOptions: (b) =>
      rows(b, 'proposals')
        .filter((x) => x?.id)
        .map((x) => ({ value: String(x.id), label: String(x.title || x.id).slice(0, 50) })),
  },
  channel: {
    staticOptions: [
      { value: 'douyin', label: '抖音 douyin' },
      { value: 'tmall', label: '天猫 tmall' },
      { value: 'jd_pop', label: '京东POP jd_pop' },
    ],
  },
  target_model: {
    staticOptions: [
      { value: 'seedance', label: 'Seedance 2.0（默认·中文整段）' },
      { value: 'veo', label: 'Google Veo（英文）' },
      { value: 'jimeng', label: '即梦' },
      { value: 'generic', label: '通用' },
    ],
  },
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * 个别工具的同名参数语义不同 → 不上智能下拉 (`tool:param`):
 * send_wecom_message.channel 是 webhook 名 (alert/daily) 不是销售渠道。
 */
export const SMART_PARAM_EXCLUDE = new Set(['send_wecom_message:channel'])
