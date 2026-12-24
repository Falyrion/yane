// -----------------------------------------------------------------------------
// Time scales: what one column of the date bar stands for, the stretch of time a
// timeline shows, and the labels of both date bar rows.
//
// Every position is a day number (see dates.ts). A scale names two units: the
// bottom row's (one column) and the top row's, which groups columns.
//
//   - Calendar years (`year`): boundaries fall where the year people write is a
//     multiple of the unit, and at 1 CE, since there's no year 0 to write. So 100-year
//     columns run 200 BCE, 100 BCE, 1 CE, 100, 200, etc. The column from 100 BCE to 1 CE
//     is a year longer than the rest, which no one can see at that scale. The years are
//     the picked calendar's (see shared/time/calendar): in the Human Era the same columns run
//     9800 HE, 9900 HE, 10,000 HE, 10,100 HE, and the year 1 is 1 HE.
//   - Deep time (`ago`): boundaries every so many years counted back from PRESENT,
//     so they read as round "years ago".
// -----------------------------------------------------------------------------

import {
  agoLabel,
  civilDate,
  dayNumber,
  monthName,
  PRESENT,
  yearLabel,
  yearNumber,
  yearStart,
  type DatePrecision,
} from './dates'
import { fromCalendarYear, toCalendarYear, withEra } from '@/shared/time/calendar'
import { i18n } from '@/shared/i18n'

export type Unit =
  | { kind: 'day' }
  | { kind: 'month' }
  | { kind: 'year'; size: number }
  | { kind: 'ago'; size: number }

export const SCALE_IDS = [
  'days', 'months', 'years', '5y', '10y', '50y', '100y', '1000y',
  '10ky', '100ky', '1my', '10my', '100my',
] as const

export type ScaleId = (typeof SCALE_IDS)[number]

export interface Scale {
  id: ScaleId
  label: string // the translation key of its name
  bottom: Unit
  top: Unit
  // Width of one bottom row column, in px.
  cellWidth: number
  // Columns shown before and after today when the items don't say otherwise.
  before: number
  after: number
  // What dragging a bar snaps to: whole days, months or years, `size` at a time.
  // An item dated less precisely moves by its own precision instead (a year-only
  // item by whole years).
  step: DragStep
}

export interface DragStep {
  unit: DatePrecision
  size: number
}

const snap = (unit: DatePrecision, size: number): DragStep => ({ unit, size })
const day: Unit = { kind: 'day' }
const month: Unit = { kind: 'month' }
const years = (size: number): Unit => ({ kind: 'year', size })
const ago = (size: number): Unit => ({ kind: 'ago', size })

export const SCALES: Scale[] = [
  { id: 'days', label: 'editorNote.timeline.scales.days', bottom: day, top: month, cellWidth: 40, before: 40, after: 60, step: snap('day', 1) },
  { id: 'months', label: 'editorNote.timeline.scales.months', bottom: month, top: years(1), cellWidth: 120, before: 12, after: 24, step: snap('day', 1) },
  { id: 'years', label: 'editorNote.timeline.scales.years', bottom: years(1), top: years(10), cellWidth: 120, before: 12, after: 20, step: snap('month', 1) },
  { id: '5y', label: 'editorNote.timeline.scales.y5', bottom: years(5), top: years(50), cellWidth: 120, before: 12, after: 16, step: snap('year', 1) },
  { id: '10y', label: 'editorNote.timeline.scales.y10', bottom: years(10), top: years(100), cellWidth: 120, before: 12, after: 16, step: snap('year', 1) },
  { id: '50y', label: 'editorNote.timeline.scales.y50', bottom: years(50), top: years(500), cellWidth: 120, before: 12, after: 10, step: snap('year', 5) },
  { id: '100y', label: 'editorNote.timeline.scales.y100', bottom: years(100), top: years(1000), cellWidth: 120, before: 12, after: 10, step: snap('year', 10) },
  { id: '1000y', label: 'editorNote.timeline.scales.y1000', bottom: years(1000), top: years(10_000), cellWidth: 120, before: 12, after: 6, step: snap('year', 100) },
  { id: '10ky', label: 'editorNote.timeline.scales.ky10', bottom: ago(1e4), top: ago(1e5), cellWidth: 120, before: 12, after: 0, step: snap('year', 1e3) },
  { id: '100ky', label: 'editorNote.timeline.scales.ky100', bottom: ago(1e5), top: ago(1e6), cellWidth: 120, before: 12, after: 0, step: snap('year', 1e4) },
  { id: '1my', label: 'editorNote.timeline.scales.my1', bottom: ago(1e6), top: ago(1e7), cellWidth: 120, before: 12, after: 0, step: snap('year', 1e5) },
  { id: '10my', label: 'editorNote.timeline.scales.my10', bottom: ago(1e7), top: ago(1e8), cellWidth: 120, before: 12, after: 0, step: snap('year', 1e6) },
  { id: '100my', label: 'editorNote.timeline.scales.my100', bottom: ago(1e8), top: ago(1e9), cellWidth: 120, before: 12, after: 0, step: snap('year', 1e7) },
]

export const DEFAULT_SCALE: ScaleId = 'days'

export function scaleById(id: unknown): Scale {
  return SCALES.find((scale) => scale.id === id) ?? SCALES[0]
}

// The next finer (-1) or coarser (+1) scale, or null past either end.
export function stepScale(id: ScaleId, direction: -1 | 1): Scale | null {
  const index = SCALES.findIndex((scale) => scale.id === id)
  return SCALES[index + direction] ?? null
}

// The finest scale on which `days` fit in `width` px, else the coarsest one.
export function fitScale(days: number, width: number): Scale {
  return SCALES.find((scale) => days * (scale.cellWidth / unitDays(scale.bottom)) <= width) ?? SCALES[SCALES.length - 1]
}

// The most columns a timeline lays out. Widening the range to cover every item
// stops here, so a far-off item can't make thousands of columns.
export const MAX_CELLS = 400

// -----------------------------------------------------------------------------
// Unit boundaries
// -----------------------------------------------------------------------------

function mod(a: number, n: number): number {
  return ((a % n) + n) % n
}

// These three count in the calendar's years, with a year 0 (see toCalendarYear).

// Calendar year boundary at or before `year`.
function calendarFloor(year: number, size: number): number {
  if (year >= 1) return Math.max(1, year - mod(year, size))
  return 1 - Math.ceil((1 - year) / size) * size
}

// Calendar year boundary after the boundary `year`.
function calendarNext(year: number, size: number): number {
  if (year >= 1) return year - mod(year, size) + size
  const bc = 1 - year - size
  return bc <= 0 ? 1 : 1 - bc
}

// Calendar year boundary before the boundary `year`.
function calendarPrev(year: number, size: number): number {
  if (year > 1) return Math.max(1, year - size)
  return 1 - (1 - year + size)
}

// The average length of a unit in days, for column widths.
export function unitDays(unit: Unit): number {
  switch (unit.kind) {
    case 'day':
      return 1
    case 'month':
      return 365.2425 / 12
    default:
      return 365.2425 * unit.size
  }
}

// The unit boundary at or before a day.
export function floorDay(dayNumberValue: number, unit: Unit): number {
  if (unit.kind === 'day') return dayNumberValue
  const date = civilDate(dayNumberValue)
  switch (unit.kind) {
    case 'month':
      return dayNumber(date.year, date.month, 1)
    case 'year':
      return yearStart(fromCalendarYear(calendarFloor(toCalendarYear(date.year), unit.size)))
    case 'ago':
      return yearStart(PRESENT - Math.ceil((PRESENT - date.year) / unit.size) * unit.size)
  }
}

// The boundary after a boundary.
export function nextBoundary(boundary: number, unit: Unit): number {
  if (unit.kind === 'day') return boundary + 1
  const date = civilDate(boundary)
  switch (unit.kind) {
    case 'month':
      return date.month === 12 ? yearStart(date.year + 1) : dayNumber(date.year, date.month + 1, 1)
    case 'year':
      return yearStart(fromCalendarYear(calendarNext(toCalendarYear(date.year), unit.size)))
    case 'ago':
      return yearStart(date.year + unit.size)
  }
}

// The boundary before a boundary.
export function prevBoundary(boundary: number, unit: Unit): number {
  if (unit.kind === 'day') return boundary - 1
  const date = civilDate(boundary)
  switch (unit.kind) {
    case 'month':
      return date.month === 1 ? dayNumber(date.year - 1, 12, 1) : dayNumber(date.year, date.month - 1, 1)
    case 'year':
      return yearStart(fromCalendarYear(calendarPrev(toCalendarYear(date.year), unit.size)))
    case 'ago':
      return yearStart(date.year - unit.size)
  }
}

// A boundary `steps` units away (negative: earlier).
export function shiftBoundary(boundary: number, unit: Unit, steps: number): number {
  if (unit.kind === 'day') return boundary + steps
  let result = boundary
  for (let i = 0; i < Math.abs(steps); i++) result = steps > 0 ? nextBoundary(result, unit) : prevBoundary(result, unit)
  return result
}

// -----------------------------------------------------------------------------
// The stretch of time on screen
// -----------------------------------------------------------------------------

export interface TimelineRange {
  // First day shown, and the day after the last one: [start, end).
  start: number
  end: number
  pxPerDay: number
  // Width of the whole timeline, in px.
  width: number
}

// Columns of room left before the first item and after the last one.
const ITEM_MARGIN = 2

// Whether [low, high) fits in MAX_CELLS columns, with two columns of slack for
// flooring both ends to unit boundaries.
function fits(low: number, high: number, unit: Unit): boolean {
  return (high - low) / unitDays(unit) <= MAX_CELLS - 2 * ITEM_MARGIN - 2
}

// What a scale shows, in order of preference:
//   1. a window of columns around today, widened to cover every item;
//   2. just the items, with a little room around them, when today is too far off
//      (a history of ancient Rome on the years scale);
//   3. a window starting at the first item, when even the items alone are too
//      spread out for this scale (a long history on the days scale).
// Never more than MAX_CELLS columns.
export function timelineRange(scale: Scale, today: number, spans: { startDay: number; endDay: number }[]): TimelineRange {
  const unit = scale.bottom
  const anchor = floorDay(today, unit)
  let start = shiftBoundary(anchor, unit, -scale.before)
  let end = shiftBoundary(anchor, unit, scale.after + 1)
  if (spans.length > 0) {
    let low = Infinity
    let high = -Infinity
    for (const span of spans) {
      low = Math.min(low, span.startDay)
      high = Math.max(high, span.endDay)
    }
    const around = (from: number, to: number) => {
      start = shiftBoundary(floorDay(from, unit), unit, -ITEM_MARGIN)
      end = shiftBoundary(nextBoundary(floorDay(to - 1, unit), unit), unit, ITEM_MARGIN)
    }
    if (fits(Math.min(low, start), Math.max(high, end), unit)) {
      around(Math.min(low, start), Math.max(high, end))
    } else if (fits(low, high, unit)) {
      around(low, high)
    } else {
      start = shiftBoundary(floorDay(low, unit), unit, -ITEM_MARGIN)
      end = shiftBoundary(start, unit, scale.before + scale.after + 1)
    }
  }
  const pxPerDay = scale.cellWidth / unitDays(unit)
  return { start, end, pxPerDay, width: (end - start) * pxPerDay }
}

// Position of a day, in px from the timeline's left edge.
export function xOfDay(range: TimelineRange, dayNumberValue: number): number {
  return (dayNumberValue - range.start) * range.pxPerDay
}

// The day at a position, in px from the timeline's left edge.
export function dayAtX(range: TimelineRange, x: number): number {
  return Math.floor(range.start + x / range.pxPerDay)
}

// -----------------------------------------------------------------------------
// Date bar
// -----------------------------------------------------------------------------

export interface Cell {
  start: number
  left: number
  width: number
  label: string
  weekend: boolean
  today: boolean
}

export interface CellGroup {
  left: number
  width: number
  label: string
}

function bottomLabel(start: number, unit: Unit): string {
  const date = civilDate(start)
  switch (unit.kind) {
    case 'day':
      return String(date.day)
    case 'month':
      return monthName(date.month)
    case 'year':
      return yearLabel(date.year)
    case 'ago':
      return agoLabel(date.year, true)
  }
}

function topLabel(start: number, end: number, unit: Unit, width: number): string {
  if (width < 44) return ''
  const date = civilDate(start)
  switch (unit.kind) {
    case 'day':
      return String(date.day)
    case 'month':
      return width >= 150
        ? i18n.global.t('editorNote.timeline.dates.monthYear', { month: monthName(date.month, 'long'), year: yearLabel(date.year) })
        : monthName(date.month)
    case 'year': {
      if (unit.size === 1 || width < 110) return yearLabel(date.year)
      // No group reaches over the calendar's year 1, so both ends are in one era.
      const first = toCalendarYear(date.year)
      const last = toCalendarYear(civilDate(end - 1).year)
      if (unit.size === 10 && first >= 1 && first % 10 === 0) {
        return withEra(i18n.global.t('editorNote.timeline.dates.decade', { year: yearNumber(first) }), 'after')
      }
      if (last <= 0) return withEra(`${yearNumber(1 - first)}–${yearNumber(1 - last)}`, 'before')
      return withEra(`${yearNumber(first)}–${yearNumber(last)}`, 'after')
    }
    case 'ago':
      return agoLabel(date.year, width < 150)
  }
}

// The columns of the bottom row and their groups in the top row.
export function timelineCells(scale: Scale, range: TimelineRange, today: number): { cells: Cell[]; groups: CellGroup[] } {
  const cells: Cell[] = []
  const groups: (CellGroup & { key: number; start: number; end: number })[] = []
  const isDays = scale.bottom.kind === 'day'
  for (let start = range.start; start < range.end && cells.length < MAX_CELLS; ) {
    const end = nextBoundary(start, scale.bottom)
    const left = xOfDay(range, start)
    const width = xOfDay(range, end) - left
    const weekday = mod(start + 4, 7) // 1970-01-01 was a Thursday; 0 is Sunday
    cells.push({
      start,
      left,
      width,
      label: bottomLabel(start, scale.bottom),
      weekend: isDays && (weekday === 0 || weekday === 6),
      today: isDays && start === today,
    })
    const key = floorDay(start, scale.top)
    const group = groups[groups.length - 1]
    if (group && group.key === key) {
      group.width += width
      group.end = end
    } else {
      groups.push({ key, start, end, left, width, label: '' })
    }
    start = end
  }
  return {
    cells,
    groups: groups.map((group) => ({
      left: group.left,
      width: group.width,
      label: topLabel(group.key, nextBoundary(group.key, scale.top), scale.top, group.width),
    })),
  }
}
