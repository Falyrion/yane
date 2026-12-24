import { afterEach, describe, expect, it } from 'vitest'
import { CALENDARS, DEFAULT_CALENDAR, calendar } from '@/shared/time/calendar'
import { civilDate, dayNumber, PRESENT, yearStart } from './dates'
import {
  fitScale,
  floorDay,
  MAX_CELLS,
  stepScale,
  nextBoundary,
  prevBoundary,
  scaleById,
  SCALES,
  timelineCells,
  timelineRange,
  type Unit,
} from './scales'

const today = dayNumber(2026, 11, 7)

afterEach(() => {
  calendar.value = DEFAULT_CALENDAR
})

function yearsFrom(startYear: number, unit: Unit, count: number): number[] {
  const out: number[] = []
  let boundary = floorDay(yearStart(startYear), unit)
  for (let i = 0; i < count; i++) {
    out.push(civilDate(boundary).year)
    boundary = nextBoundary(boundary, unit)
  }
  return out
}

describe('unit boundaries', () => {
  it.each(CALENDARS)('step forward and back to the same boundary on every scale (%s)', (id) => {
    calendar.value = id
    const days = [today, dayNumber(-43, 3, 15), yearStart(-3299), yearStart(-9990), yearStart(-10_500), yearStart(PRESENT - 66_000_000) + 100]
    for (const scale of SCALES) {
      for (const unit of [scale.bottom, scale.top]) {
        for (const value of days) {
          const boundary = floorDay(value, unit)
          expect(boundary).toBeLessThanOrEqual(value)
          expect(floorDay(boundary, unit)).toBe(boundary)
          expect(nextBoundary(boundary, unit)).toBeGreaterThan(value)
          expect(prevBoundary(nextBoundary(boundary, unit), unit)).toBe(boundary)
        }
      }
    }
  })

  it('puts calendar boundaries on round years, with 1 CE after 1 BCE', () => {
    // 200 BCE, 100 BCE, 1 CE, 100, 200 in astronomical years
    expect(yearsFrom(-150, { kind: 'year', size: 100 }, 5)).toEqual([-199, -99, 1, 100, 200])
    // 20 BCE, 10 BCE, 1 CE, 10, 20
    expect(yearsFrom(-15, { kind: 'year', size: 10 }, 5)).toEqual([-19, -9, 1, 10, 20])
    expect(yearsFrom(-2, { kind: 'year', size: 1 }, 4)).toEqual([-2, -1, 0, 1])
  })

  it('puts them on round years of the Human Era, with 1 HE after 1 BHE', () => {
    calendar.value = 'human-era'
    // 9900 HE, 10,000 HE, 10,100 HE
    expect(yearsFrom(-50, { kind: 'year', size: 100 }, 3)).toEqual([-100, 0, 100])
    // 1000 BHE, 1 HE, 1000 HE, 2000 HE
    expect(yearsFrom(-10_500, { kind: 'year', size: 1000 }, 4)).toEqual([-10_999, -9999, -9000, -8000])
  })

  it('puts deep-time boundaries on round years ago', () => {
    const unit: Unit = { kind: 'ago', size: 1_000_000 }
    const boundary = floorDay(yearStart(PRESENT - 66_000_000 + 5), unit)
    expect(civilDate(boundary).year).toBe(PRESENT - 66_000_000)
    expect(civilDate(nextBoundary(boundary, unit)).year).toBe(PRESENT - 65_000_000)
  })
})

describe('the stretch of time on screen', () => {
  it('shows a window around today without items', () => {
    const scale = scaleById('days')
    const range = timelineRange(scale, today, [])
    expect(range.start).toBe(today - 40)
    expect(range.end).toBe(today + 61)
    expect(range.width).toBe(101 * 40)
  })

  it('widens to cover every item when it fits', () => {
    const scale = scaleById('50y')
    const range = timelineRange(scale, today, [{ startDay: yearStart(1400), endDay: yearStart(1601) }])
    expect(civilDate(range.start).year).toBe(1300) // two columns of room before the first item
    expect(range.end).toBeGreaterThan(today)
  })

  it('shows just the items when today is too far off', () => {
    const scale = scaleById('years')
    const range = timelineRange(scale, today, [{ startDay: yearStart(-49), endDay: yearStart(-30) }])
    expect(civilDate(range.start).year).toBe(-51)
    expect(civilDate(range.end).year).toBe(-28)
  })

  it('starts at the first item when the items are too spread out for the scale', () => {
    const scale = scaleById('days')
    const range = timelineRange(scale, today, [{ startDay: yearStart(-3299), endDay: yearStart(-1199) }])
    expect(range.start).toBe(yearStart(-3299) - 2)
    expect(range.end - range.start).toBe(101)
  })

  it('reaches back to the Big Bang', () => {
    const scale = scaleById('100my')
    const bigBang = yearStart(PRESENT - 13_800_000_000)
    const range = timelineRange(scale, today, [{ startDay: bigBang, endDay: bigBang + 366 }])
    expect(range.start).toBeLessThanOrEqual(bigBang)
    const { cells } = timelineCells(scale, range, today)
    expect(cells.length).toBeLessThanOrEqual(MAX_CELLS)
    expect(cells[0].label).toBe('14 Ga') // two columns of room before 13.8 Ga
    expect(cells.map((cell) => cell.label)).toContain('13.8 Ga')
  })

  it('steps to the next finer or coarser scale', () => {
    expect(stepScale('years', -1)?.id).toBe('months')
    expect(stepScale('years', 1)?.id).toBe('5y')
    expect(stepScale('days', -1)).toBeNull()
    expect(stepScale('100my', 1)).toBeNull()
  })

  it('picks the finest scale the items fit on', () => {
    expect(fitScale(14, 800).id).toBe('days') // two weeks at 40 px a day
    expect(fitScale(180, 800).id).toBe('months') // six months at 120 px a month
    expect(fitScale(365, 800).id).toBe('years')
    expect(fitScale(365.2425 * 2100, 800).id).toBe('1000y') // 3300 BCE to today
    expect(fitScale(365.2425 * 66e6, 800).id).toBe('10my')
    expect(fitScale(365.2425 * 50e9, 800).id).toBe('100my') // more than fits anywhere
  })

  it('every scale has a default name and falls back to days', () => {
    expect(scaleById('nope').id).toBe('days')
    expect(new Set(SCALES.map((scale) => scale.id)).size).toBe(SCALES.length)
  })
})

describe('date bar', () => {
  it('marks weekends and today on the days scale', () => {
    const scale = scaleById('days')
    const { cells, groups } = timelineCells(scale, timelineRange(scale, today, []), today)
    const todayCell = cells.find((cell) => cell.today)
    expect(todayCell?.label).toBe('7')
    expect(todayCell?.weekend).toBe(true) // Nov 7, 2026 is a Saturday
    expect(cells.find((cell) => cell.start === dayNumber(2026, 11, 9))?.weekend).toBe(false)
    expect(groups.map((group) => group.label)).toContain('November 2026')
  })

  it.each(CALENDARS)('fills the timeline exactly (%s)', (id) => {
    calendar.value = id
    for (const scale of SCALES) {
      const range = timelineRange(scale, today, [])
      const { cells, groups } = timelineCells(scale, range, today)
      const cellWidth = cells.reduce((sum, cell) => sum + cell.width, 0)
      const groupWidth = groups.reduce((sum, group) => sum + group.width, 0)
      expect(cellWidth).toBeCloseTo(range.width, 3)
      expect(groupWidth).toBeCloseTo(range.width, 3)
    }
  })

  it('labels decades, BCE spans and deep time', () => {
    const years = scaleById('years')
    const recent = timelineCells(years, timelineRange(years, today, []), today)
    expect(recent.groups.map((group) => group.label)).toContain('2020s')

    const bc = timelineCells(years, timelineRange(years, today, [{ startDay: yearStart(-49), endDay: yearStart(-30) }]), today)
    expect(bc.groups.map((group) => group.label)).toContain('50–41 BCE')
    expect(bc.cells.map((cell) => cell.label)).toContain('44 BCE')

    calendar.value = 'human-era'
    const human = timelineCells(years, timelineRange(years, today, []), today)
    expect(human.groups.map((group) => group.label)).toContain('12,020s HE')
    expect(human.cells.map((cell) => cell.label)).toContain('12,026 HE')
    const centuries = scaleById('100y')
    const long = timelineCells(centuries, timelineRange(centuries, today, []), today)
    expect(long.cells.map((cell) => cell.label)).toEqual(expect.arrayContaining(['11,900 HE', '12,000 HE']))
    expect(long.groups.map((group) => group.label)).toContain('11,000–11,999 HE')

    const deep = scaleById('1my')
    const { cells } = timelineCells(deep, timelineRange(deep, today, []), today)
    expect(cells.map((cell) => cell.label)).toEqual(expect.arrayContaining(['12 Ma', '1 Ma', 'Present']))
  })
})
