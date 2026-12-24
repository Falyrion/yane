import { describe, expect, it } from 'vitest'
import { parseDurationMs, readDurationToken } from './themeTokens'

describe('parseDurationMs', () => {
  it('reads milliseconds and seconds', () => {
    expect(parseDurationMs('300ms')).toBe(300)
    expect(parseDurationMs('0.3s')).toBe(300)
    expect(parseDurationMs('.25s')).toBe(250)
    expect(parseDurationMs(' 0s ')).toBe(0)
  })

  it('rejects what isn\'t a time', () => {
    expect(parseDurationMs('')).toBeNull()
    expect(parseDurationMs('300')).toBeNull()
    expect(parseDurationMs('fast')).toBeNull()
    expect(parseDurationMs('-1s')).toBeNull()
  })
})

describe('readDurationToken', () => {
  it('falls back outside a browser', () => {
    expect(readDurationToken('--note-drop-cursor-animation-duration', 300)).toBe(300)
  })
})
