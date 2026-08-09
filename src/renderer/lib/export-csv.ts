// src/renderer/lib/export-csv.ts
//
// CSV 导出工具 (renderer 共用): BOM + utf-8 (Excel 打开不乱码), 标准 CSV 转义
// (含逗号/引号/换行的单元格双引号包裹), Blob + 临时 <a download> 触发浏览器下载.
export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number | null)[][],
): void {
  const esc = (cell: string | number | null): string => {
    if (cell == null) return ''
    const s = String(cell)
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))]
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
