import { describe, expect, it } from 'vitest'
import { formatDateTime } from './formatDateTime'

// Tests run in English, which would write am/pm by default.
describe('formatDateTime', () => {
  it('writes the time with the 24-hour clock', () => {
    expect(formatDateTime(new Date(2026, 11, 24, 15, 4).getTime())).toBe('Dec 24, 2026, 15:04')
    expect(formatDateTime(new Date(2026, 11, 24, 0, 5).getTime())).toBe('Dec 24, 2026, 00:05')
  })
})
