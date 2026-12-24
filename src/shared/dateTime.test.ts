import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, dateFormat, formatDate, formatDateTime, formatTime,
  isDateFormat, isTimeFormat, timeFormat,
} from './dateTime'
import { DEFAULT_CALENDAR, calendar } from './calendar'

const morning = new Date(2026, 0, 5, 7, 3)
const evening = new Date(2026, 11, 31, 23, 59)
const midnight = new Date(2026, 0, 5, 0, 0)
const noon = new Date(2026, 0, 5, 12, 0)

afterEach(() => {
  dateFormat.value = DEFAULT_DATE_FORMAT
  timeFormat.value = DEFAULT_TIME_FORMAT
  calendar.value = DEFAULT_CALENDAR
})

describe('formatDate', () => {
  it('reads the same in both Gregorian calendars', () => {
    calendar.value = 'gregorian-traditional'
    expect(formatDate(evening, 'dmy')).toBe('31.12.2026')
  })

  it('marks every date in the Human Era', () => {
    calendar.value = 'human-era'
    expect(formatDate(evening, 'dmy')).toBe('31.12.12026 HE')
    expect(formatDate(evening, 'mdy')).toBe('12/31/12026 HE')
    expect(formatDate(evening, 'ymd')).toBe('12026-12-31 HE')
    expect(formatDateTime(evening)).toBe('31.12.12026 HE, 23:59')
  })

  it('writes the day first, with dots', () => {
    expect(formatDate(morning, 'dmy')).toBe('05.01.2026')
    expect(formatDate(evening, 'dmy')).toBe('31.12.2026')
  })

  it('writes the month first, with slashes', () => {
    expect(formatDate(morning, 'mdy')).toBe('01/05/2026')
    expect(formatDate(evening, 'mdy')).toBe('12/31/2026')
  })

  it('writes the year first, with dashes', () => {
    expect(formatDate(morning, 'ymd')).toBe('2026-01-05')
    expect(formatDate(evening, 'ymd')).toBe('2026-12-31')
  })
})

describe('formatTime', () => {
  it('writes a 24-hour clock', () => {
    expect([midnight, morning, noon, evening].map((time) => formatTime(time, '24h'))).toEqual(['00:00', '07:03', '12:00', '23:59'])
  })

  it('writes a 12-hour clock with AM and PM', () => {
    expect([midnight, morning, noon, evening].map((time) => formatTime(time, '12h'))).toEqual(['12:00 AM', '7:03 AM', '12:00 PM', '11:59 PM'])
  })
})

describe('the formats in use', () => {
  it('are day first and 24 hours until others are picked', () => {
    expect(formatDateTime(evening)).toBe('31.12.2026, 23:59')
  })

  it('are picked apart from each other', () => {
    dateFormat.value = 'mdy'
    expect(formatDateTime(evening)).toBe('12/31/2026, 23:59')
    timeFormat.value = '12h'
    expect(formatDateTime(evening)).toBe('12/31/2026, 11:59 PM')
    dateFormat.value = 'dmy'
    expect(formatDateTime(evening)).toBe('31.12.2026, 11:59 PM')
  })
})

it('tells formats from other values', () => {
  expect([isDateFormat('mdy'), isDateFormat('ymd'), isDateFormat('ydm'), isDateFormat(null)]).toEqual([true, true, false, false])
  expect([isTimeFormat('12h'), isTimeFormat('dmy'), isTimeFormat(undefined)]).toEqual([true, false, false])
})
