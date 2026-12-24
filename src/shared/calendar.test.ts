import { afterEach, describe, expect, it } from 'vitest'
import {
  CALENDARS, DEFAULT_CALENDAR, calendar, eraMarker, eraYear, isCalendar, withEra, withMarker, yearOfEra,
} from './calendar'

afterEach(() => {
  calendar.value = DEFAULT_CALENDAR
})

describe('years', () => {
  it('have no year 0 in the Gregorian calendars', () => {
    for (const id of ['gregorian-academic', 'gregorian-traditional'] as const) {
      expect(eraYear(2026, id)).toEqual({ era: 'after', year: 2026 })
      expect(eraYear(1, id)).toEqual({ era: 'after', year: 1 })
      expect(eraYear(0, id)).toEqual({ era: 'before', year: 1 })
      expect(eraYear(-43, id)).toEqual({ era: 'before', year: 44 })
    }
  })

  it('count from 10,000 BC in the Human Era', () => {
    expect(eraYear(2026, 'human-era')).toEqual({ era: 'after', year: 12_026 })
    expect(eraYear(1, 'human-era')).toEqual({ era: 'after', year: 10_001 })
    expect(eraYear(0, 'human-era')).toEqual({ era: 'after', year: 10_000 }) // 1 BC
    expect(eraYear(-43, 'human-era')).toEqual({ era: 'after', year: 9957 }) // 44 BC
    expect(eraYear(-9999, 'human-era')).toEqual({ era: 'after', year: 1 }) // 10,000 BC
    expect(eraYear(-10_000, 'human-era')).toEqual({ era: 'before', year: 1 }) // 10,001 BC
  })

  it('convert back to the same year', () => {
    for (const id of CALENDARS) {
      for (const year of [2026, 1, 0, -1, -43, -9999, -10_000, -10_001, -66_000_000]) {
        const written = eraYear(year, id)
        expect(yearOfEra(written.era, written.year, id)).toBe(year)
      }
    }
  })
})

describe('era markers', () => {
  it('are named by the calendar', () => {
    expect(CALENDARS.map((id) => [eraMarker('before', id), eraMarker('after', id)])).toEqual([
      ['BCE', 'CE'],
      ['BC', 'AD'],
      ['BHE', 'HE'],
    ])
  })

  it('show after year 1 only in the Human Era, unless asked for', () => {
    expect(CALENDARS.map((id) => withEra('44', 'before', id))).toEqual(['44 BCE', '44 BC', '44 BHE'])
    expect(CALENDARS.map((id) => withEra('2026', 'after', id))).toEqual(['2026', '2026', '2026 HE'])
    expect(withMarker('2026', 'after', 'gregorian-academic')).toBe('2026 CE')
  })

  it('follow the calendar in use', () => {
    expect(withEra('44', 'before')).toBe('44 BCE')
    calendar.value = 'gregorian-traditional'
    expect(withEra('44', 'before')).toBe('44 BC')
  })
})

it('tells calendars from other values', () => {
  expect([isCalendar('human-era'), isCalendar('hebrew'), isCalendar(null)]).toEqual([true, false, false])
})
