import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime, formatTime } from '../time/dateTime'

describe('slash command date and time', () => {
  const morning = new Date(2026, 0, 5, 7, 3)
  const evening = new Date(2026, 11, 31, 23, 59)

  it('formats the time as HH:mm, on a 24-hour clock', () => {
    expect(formatTime(morning)).toBe('07:03')
    expect(formatTime(evening)).toBe('23:59')
    expect(formatTime(new Date(2026, 0, 5, 0, 0))).toBe('00:00')
  })

  it('formats the date as DD-MM-YYYY', () => {
    expect(formatDate(morning)).toBe('05-01-2026')
    expect(formatDate(evening)).toBe('31-12-2026')
  })

  it('formats both as DD-MM-YYYY HH:mm', () => {
    expect(formatDateTime(morning)).toBe('05-01-2026 07:03')
    expect(formatDateTime(evening)).toBe('31-12-2026 23:59')
  })
})
