import { describe, expect, it } from 'vitest'
import {
  agoLabel,
  civilDate,
  dateLabel,
  dayAfter,
  dayNumber,
  daysInMonth,
  firstDay,
  formatDate,
  isLeapYear,
  parseDate,
  PRESENT,
  rangeLabel,
  todayDayNumber,
  yearLabel,
  yearStart,
  shiftDate,
  truncateDate,
  precisionOf,
  MIN_YEAR,
  dateToFields,
  fieldsToDate,
  switchEra,
  type DateFields,
} from './dates'

describe('day numbers', () => {
  it('counts from 1970-01-01', () => {
    expect(dayNumber(1970, 1, 1)).toBe(0)
    expect(dayNumber(1969, 12, 31)).toBe(-1)
    expect(dayNumber(2000, 3, 1)).toBe(11017)
  })

  it('goes back and forth for any year, deep time included', () => {
    const days = [0, -1, 719468, -719468, 11017, -1_000_000, 123_456_789, -5_113_500_000_000]
    for (const value of days) {
      const date = civilDate(value)
      expect(dayNumber(date.year, date.month, date.day)).toBe(value)
    }
  })

  it('runs straight through year 0 (1 BC)', () => {
    expect(dayNumber(0, 12, 31) + 1).toBe(dayNumber(1, 1, 1))
    expect(civilDate(dayNumber(1, 1, 1) - 1)).toEqual({ year: 0, month: 12, day: 31 })
    expect(yearStart(1) - yearStart(0)).toBe(366) // year 0 is a leap year
  })

  it('knows leap years before year 1', () => {
    expect(isLeapYear(0)).toBe(true)
    expect(isLeapYear(-4)).toBe(true)
    expect(isLeapYear(-100)).toBe(false)
    expect(isLeapYear(-400)).toBe(true)
    expect(isLeapYear(1900)).toBe(false)
    expect(isLeapYear(2024)).toBe(true)
    expect(daysInMonth(-4, 2)).toBe(29)
    expect(daysInMonth(2026, 2)).toBe(28)
  })

  it("reads today's date from the computer's local date", () => {
    expect(todayDayNumber(new Date(2026, 10, 7, 23, 30))).toBe(dayNumber(2026, 11, 7))
  })
})

describe('stored dates', () => {
  it('reads full, month-only and year-only dates', () => {
    expect(parseDate('2026-11-24')).toEqual({ year: 2026, month: 11, day: 24 })
    expect(parseDate('-0043-03')).toEqual({ year: -43, month: 3 })
    expect(parseDate('-3299')).toEqual({ year: -3299 })
    expect(parseDate('-65998000')).toEqual({ year: -65_998_000 })
  })

  it('rejects anything else', () => {
    for (const bad of ['', 'abc', '2026-13', '2026-02-30', '2026-2-3', '-0001-00', '1e5', null, 12]) {
      expect(parseDate(bad)).toBeNull()
    }
    expect(parseDate('-99999999999')).toBeNull() // before the Big Bang
  })

  it('writes dates back in the same form', () => {
    expect(formatDate({ year: -43, month: 3, day: 15 })).toBe('-0043-03-15')
    expect(formatDate({ year: 5 })).toBe('0005')
    expect(formatDate({ year: 2026, month: 11 })).toBe('2026-11')
    for (const text of ['2026-11-24', '-0043-03', '-3299', '0000', '-65998000']) {
      expect(formatDate(parseDate(text)!)).toBe(text)
    }
  })

  it('covers the whole year or month when only that is known', () => {
    expect(dayAfter({ year: 2024 }) - firstDay({ year: 2024 })).toBe(366)
    expect(dayAfter({ year: 2026, month: 2 }) - firstDay({ year: 2026, month: 2 })).toBe(28)
    expect(dayAfter({ year: 2026, month: 12 })).toBe(dayNumber(2027, 1, 1))
    expect(dayAfter({ year: 2026, month: 11, day: 7 }) - firstDay({ year: 2026, month: 11, day: 7 })).toBe(1)
  })
})

describe('shifting dates', () => {
  it('moves by days, months and years, keeping the precision', () => {
    expect(shiftDate({ year: 2026, month: 12, day: 30 }, 'day', 3)).toEqual({ year: 2027, month: 1, day: 2 })
    expect(shiftDate({ year: 2026, month: 1, day: 31 }, 'month', 1)).toEqual({ year: 2026, month: 2, day: 28 })
    expect(shiftDate({ year: 0, month: 2 }, 'month', -3)).toEqual({ year: -1, month: 11 })
    expect(shiftDate({ year: 2024, month: 2, day: 29 }, 'year', 1)).toEqual({ year: 2025, month: 2, day: 28 })
    expect(shiftDate({ year: -43 }, 'year', 44)).toEqual({ year: 1 })
    expect(shiftDate({ year: MIN_YEAR }, 'year', -1)).toBeNull()
  })

  it('cuts dates down to a precision', () => {
    expect(truncateDate({ year: 2026, month: 11, day: 7 }, 'month')).toEqual({ year: 2026, month: 11 })
    expect(truncateDate({ year: 2026 }, 'day')).toEqual({ year: 2026 })
    expect(precisionOf({ year: 2026, month: 11 })).toBe('month')
  })
})

describe('the date form', () => {
  it('shows a date in the era its label uses', () => {
    expect(dateToFields({ year: -43, month: 3, day: 15 })).toMatchObject({ era: 'bc', year: '44', month: '3', day: '15' })
    expect(dateToFields({ year: 2026 })).toMatchObject({ era: 'ad', year: '2026', month: '', day: '' })
    expect(dateToFields({ year: PRESENT - 66_000_000 })).toMatchObject({ era: 'ago', amount: '66', unit: 'million' })
    expect(dateToFields({ year: PRESENT - 12_000 })).toMatchObject({ era: 'ago', amount: '12', unit: 'thousand' })
  })

  it('reads the fields back', () => {
    const fields = (patch: Partial<DateFields>): DateFields => ({ era: 'ad', year: '', month: '', day: '', amount: '', unit: 'years', ...patch })
    expect(fieldsToDate(fields({ era: 'bc', year: '44', month: '3', day: '15' }))).toEqual({ date: { year: -43, month: 3, day: 15 } })
    expect(fieldsToDate(fields({ year: '12,000' }))).toEqual({ date: { year: 12_000 } })
    expect(fieldsToDate(fields({ era: 'ago', amount: '4.5', unit: 'billion' }))).toEqual({ date: { year: PRESENT - 4_500_000_000 } })
    expect(fieldsToDate(fields({ year: '2026', month: '2', day: '30' }))).toEqual({ error: 'February 2026 has 28 days.' })
    expect(fieldsToDate(fields({ year: '0' }))).toHaveProperty('error')
    expect(fieldsToDate(fields({ era: 'ago', amount: '20', unit: 'billion' }))).toEqual({ error: 'That is before the Big Bang.' })
  })

  it('converts when switching to and from years ago, and keeps the year between AD and BC', () => {
    const bc = dateToFields({ year: -3299 })
    expect(switchEra(bc, 'ad')).toMatchObject({ era: 'ad', year: '3300' })
    expect(switchEra(bc, 'ago')).toMatchObject({ era: 'ago', amount: '5299', unit: 'years' })
    expect(switchEra(dateToFields({ year: PRESENT - 100 }, 'ago'), 'bc')).toMatchObject({ era: 'ad', year: '1900' })
  })
})

describe('labels', () => {
  it('writes BC years without a year 0', () => {
    expect(yearLabel(2026)).toBe('2026')
    expect(yearLabel(1)).toBe('1')
    expect(yearLabel(0)).toBe('1 BC')
    expect(yearLabel(-43)).toBe('44 BC')
    expect(yearLabel(-11_999)).toBe('12,000 BC')
  })

  it('writes deep time as years ago', () => {
    expect(agoLabel(PRESENT - 66_000_000)).toBe('66 million years ago')
    expect(agoLabel(PRESENT - 66_000_000, true)).toBe('66 Ma')
    expect(agoLabel(PRESENT - 4_500_000_000)).toBe('4.5 billion years ago')
    expect(agoLabel(PRESENT - 4_500_000_000, true)).toBe('4.5 Ga')
    expect(agoLabel(PRESENT - 12_000)).toBe('12,000 years ago')
    expect(agoLabel(PRESENT - 12_000, true)).toBe('12 ka')
    expect(agoLabel(PRESENT)).toBe('Present')
    expect(agoLabel(PRESENT + 1_000_000)).toBe('in 1 million years')
    expect(agoLabel(PRESENT + 1_000_000, true)).toBe('+1 Ma')
  })

  it('writes a date as precisely as it is known', () => {
    expect(dateLabel({ year: -43, month: 3, day: 15 })).toBe('Mar 15, 44 BC')
    expect(dateLabel({ year: -43, month: 3 })).toBe('Mar 44 BC')
    expect(dateLabel({ year: -3299 })).toBe('3300 BC')
    expect(dateLabel({ year: -9999 })).toBe('10,000 BC')
    expect(dateLabel({ year: PRESENT - 66_000_000, month: 5 })).toBe('66 million years ago')
  })

  it('writes ranges', () => {
    expect(rangeLabel({ year: 2026, month: 10, day: 26 }, { year: 2026, month: 11, day: 24 })).toBe('Oct 26 – Nov 24, 2026')
    expect(rangeLabel({ year: 2026, month: 11, day: 7 }, { year: 2026, month: 11, day: 7 })).toBe('Nov 7, 2026')
    expect(rangeLabel({ year: -3299 }, { year: -1199 })).toBe('3300 BC – 1200 BC')
    expect(rangeLabel({ year: 2026, month: 12, day: 17 }, { year: 2027, month: 1, day: 2 })).toBe('Dec 17, 2026 – Jan 2, 2027')
    expect(rangeLabel({ year: PRESENT - 66e6 }, { year: PRESENT - 66e6 })).toBe('66 million years ago')
    expect(rangeLabel({ year: PRESENT - 230e6 }, { year: PRESENT - 66e6 })).toBe('230–66 million years ago')
    expect(rangeLabel({ year: PRESENT - 4.5e9 }, { year: PRESENT - 66e6 })).toBe('4.5 billion years ago – 66 million years ago')
  })
})
