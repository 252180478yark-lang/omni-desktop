import { describe, it, expect } from 'vitest'
import { getDefaultCandidates, isWindows } from '@/main/claude-cli-detector'

describe('claude-cli-detector', () => {
  it('returns Windows candidates on win32', () => {
    if (!isWindows()) return
    const list = getDefaultCandidates()
    expect(list.some((p) => p.endsWith('claude.cmd'))).toBe(true)
  })

  it('returns unix candidates on non-win', () => {
    if (isWindows()) return
    const list = getDefaultCandidates()
    expect(list.some((p) => p.endsWith('claude'))).toBe(true)
  })

  it('always returns non-empty list', () => {
    expect(getDefaultCandidates().length).toBeGreaterThan(0)
  })
})
