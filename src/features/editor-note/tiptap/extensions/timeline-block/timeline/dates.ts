// -----------------------------------------------------------------------------
// Dates on a timeline
//
// A timeline has to reach far before year 1, back to the Big Bang, so it never
// uses JavaScript's Date for its items (Date stops about 271,000 years back and
// brings time zones along). Instead:
//
//   - Years are astronomical: year 0 is 1 BCE, -1 is 2 BCE, -43 is 44 BCE. With a
//     year 0 the arithmetic is plain subtraction. Eras ("BCE") only appear in labels
//     and the date form, in the calendar picked in Settings (see shared/time/calendar).
//   - Dates are stored as text, as precise as they're known: "-3299" (a year),
//     "-0043-03" (a month), "2026-11-24" (a day). A year-only date covers that
//     whole year, a month-only date the whole month.
//   - Positions are day numbers: whole days since 1970-01-01 in the (proleptic)
//     Gregorian calendar, negative before. They stay exact far beyond the Big
//     Bang (JavaScript numbers are exact up to 2^53).
//
// Dates older than 10,000 BCE read as "years ago", counted from the year 2000
// (PRESENT). At those distances the few decades between 2000 and today don't
// show, and a round count makes round labels.
// -----------------------------------------------------------------------------

import { eraYear, toCalendarYear, withEra, withMarker, yearOfEra, type Era } from '@/shared/time/calendar'
import { i18n } from '@/shared/i18n'

export interface TimelineDate {
  // Astronomical year: 0 is 1 BCE.
  year: number
  // 1–12, when known.
  month?: number
  // 1–31, when known (only together with a month).
  day?: number
}

// The year "years ago" are counted from.
export const PRESENT = 2000
// The earliest date a timeline accepts: a little before the Big Bang.
export const MIN_YEAR = PRESENT - 14_000_000_000
// The latest date a timeline accepts.
export const MAX_YEAR = 100_000_000
// Years before this one read as "years ago" instead of BCE: 10,000 BCE, or 1 HE.
export const DEEP_TIME_YEAR = -9999


// -----------------------------------------------------------------------------
// Calendar arithmetic
// -----------------------------------------------------------------------------

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

// Day number of a calendar date (Howard Hinnant's days_from_civil). Works for any
// year, negative ones included.
export function dayNumber(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yearOfEra = y - era * 400
  const shiftedMonth = (month + 9) % 12 // March = 0, so the leap day comes last
  const dayOfYear = Math.floor((153 * shiftedMonth + 2) / 5) + day - 1
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear
  return era * 146097 + dayOfEra - 719468
}

// The calendar date of a day number (Howard Hinnant's civil_from_days).
export function civilDate(days: number): Required<TimelineDate> {
  const z = days + 719468
  const era = Math.floor(z / 146097)
  const dayOfEra = z - era * 146097
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365,
  )
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100))
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153)
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9
  return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day }
}

// Day number of 1 January of a year.
export function yearStart(year: number): number {
  return dayNumber(year, 1, 1)
}

// Today's day number, from the computer's local date.
export function todayDayNumber(now: Date = new Date()): number {
  return dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

// -----------------------------------------------------------------------------
// Stored text
// -----------------------------------------------------------------------------

const DATE_PATTERN = /^(-?\d+)(?:-(\d{2})(?:-(\d{2}))?)?$/

// Reads a stored date ("2026-11-24", "-0043-03", "-3299"). Null when it isn't one.
export function parseDate(text: unknown): TimelineDate | null {
  if (typeof text !== 'string') return null
  const match = DATE_PATTERN.exec(text.trim())
  if (!match) return null
  const year = Number(match[1])
  if (!Number.isSafeInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return null
  if (match[2] === undefined) return { year }
  const month = Number(match[2])
  if (month < 1 || month > 12) return null
  if (match[3] === undefined) return { year, month }
  const day = Number(match[3])
  if (day < 1 || day > daysInMonth(year, month)) return null
  return { year, month, day }
}

// The stored text of a date: the year with at least four digits, then the month
// and day when known.
export function formatDate(date: TimelineDate): string {
  const digits = String(Math.abs(date.year)).padStart(4, '0')
  let text = date.year < 0 ? `-${digits}` : digits
  if (date.month !== undefined) {
    text += `-${String(date.month).padStart(2, '0')}`
    if (date.day !== undefined) text += `-${String(date.day).padStart(2, '0')}`
  }
  return text
}

// First day a date covers.
export function firstDay(date: TimelineDate): number {
  return dayNumber(date.year, date.month ?? 1, date.day ?? 1)
}

// The day after the last day a date covers: the next day, the next month's first
// day, or the next year's first day.
export function dayAfter(date: TimelineDate): number {
  if (date.day !== undefined && date.month !== undefined) return dayNumber(date.year, date.month, date.day) + 1
  if (date.month !== undefined) {
    return date.month === 12 ? yearStart(date.year + 1) : dayNumber(date.year, date.month + 1, 1)
  }
  return yearStart(date.year + 1)
}

// -----------------------------------------------------------------------------
// Precision and shifting
// -----------------------------------------------------------------------------

export type DatePrecision = 'day' | 'month' | 'year'

const PRECISION_RANK: Record<DatePrecision, number> = { day: 0, month: 1, year: 2 }

export function precisionOf(date: TimelineDate): DatePrecision {
  if (date.day !== undefined) return 'day'
  return date.month !== undefined ? 'month' : 'year'
}

// The less precise of two precisions: a year is coarser than a month.
export function coarser(a: DatePrecision, b: DatePrecision): DatePrecision {
  return PRECISION_RANK[a] >= PRECISION_RANK[b] ? a : b
}

// A date cut down to a precision: { year: 2026, month: 11 } at 'year' is { year: 2026 }.
export function truncateDate(date: TimelineDate, precision: DatePrecision): TimelineDate {
  if (precision === 'year' || date.month === undefined) return { year: date.year }
  if (precision === 'month' || date.day === undefined) return { year: date.year, month: date.month }
  return { year: date.year, month: date.month, day: date.day }
}

// A date moved by whole days, months or years, keeping its precision. A day that
// doesn't exist in the new month (Jan 31 + 1 month) becomes its last day. Null when
// the result is outside the dates a timeline accepts.
export function shiftDate(date: TimelineDate, unit: DatePrecision, count: number): TimelineDate | null {
  let result: TimelineDate
  if (unit === 'day') {
    const moved = civilDate(firstDay(date) + count)
    result = truncateDate(moved, precisionOf(date))
  } else if (unit === 'month') {
    const index = date.year * 12 + (date.month ?? 1) - 1 + count
    const year = Math.floor(index / 12)
    const month = index - year * 12 + 1
    result = date.month === undefined ? { year } : { year, month }
    if (date.day !== undefined) result.day = Math.min(date.day, daysInMonth(year, month))
  } else {
    const year = date.year + count
    result = { ...date, year }
    if (date.day !== undefined && date.month !== undefined) result.day = Math.min(date.day, daysInMonth(year, date.month))
  }
  return result.year >= MIN_YEAR && result.year <= MAX_YEAR ? result : null
}

// -----------------------------------------------------------------------------
// Labels
// -----------------------------------------------------------------------------

// Labels are in the app's language: the words and their order come from the
// translations (editorNote.timeline.dates), month names and number formats from the
// browser (Intl). Years and their eras are the calendar's. A computed that builds labels
// follows a switch of either, as both are reactive.

const DATES = 'editorNote.timeline.dates'
const locale = (): string => i18n.global.locale.value

// Intl formatters are costly to make, and a date bar formats hundreds of labels.
const formatters = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>()
function formatter<T extends Intl.DateTimeFormat | Intl.NumberFormat>(key: string, make: () => T): T {
  let found = formatters.get(key)
  if (!found) formatters.set(key, (found = make()))
  return found as T
}

// A month's name in the app's language: short "Mar", long "March".
export function monthName(month: number, style: 'short' | 'long' = 'short'): string {
  const lang = locale()
  return formatter(`month:${lang}:${style}`, () => new Intl.DateTimeFormat(lang, { month: style, timeZone: 'UTC' }))
    .format(Date.UTC(2000, month - 1, 1))
}

// A whole number with thousands separators: "12,000".
function grouped(value: number): string {
  const lang = locale()
  return formatter(`grouped:${lang}`, () => new Intl.NumberFormat(lang)).format(value)
}

// The number of a year, with separators only from five digits up: "2026", "12,026".
export function yearNumber(year: number): string {
  return year >= 10_000 ? grouped(year) : String(year)
}

// A year as people write it: "2026", "44 BCE", "12,000 BCE", "12,026 HE".
export function yearLabel(year: number): string {
  const written = eraYear(year)
  return withEra(yearNumber(written.year), written.era)
}

// A count of years without trailing zeros after the point: 4.5, 66, 1.25. For the
// date form's fields, which read it back, so always with a "." as the point.
function amount(value: number): string {
  return String(Number(value.toFixed(3)))
}

// The same for a label, written as the app's language writes numbers: "4.5", "4,5".
function amountLabel(value: number): string {
  const lang = locale()
  return formatter(`amount:${lang}`, () => new Intl.NumberFormat(lang, { maximumFractionDigits: 3, useGrouping: false }))
    .format(value)
}

// How a number of years reads: billions, millions, or years (plural by `years`).
type SpanUnit = 'billion' | 'million' | 'years'

// `count` is the number in that unit, which picks the plural ("1 Milliarde", "2 Milliarden").
function spanUnit(years: number): { unit: SpanUnit, value: string, count: number } {
  if (years >= 1e9) return { unit: 'billion', value: amountLabel(years / 1e9), count: years / 1e9 }
  if (years >= 1e6) return { unit: 'million', value: amountLabel(years / 1e6), count: years / 1e6 }
  return { unit: 'years', value: grouped(years), count: years }
}

// "66 million years ago" (`ago`) or "in 66 million years" (`in`). `count` picks the
// plural, for a range the larger number's.
function spanText(kind: 'ago' | 'in', unit: SpanUnit, value: string, count: number): string {
  if (unit === 'years') return i18n.global.t(`${DATES}.${kind}.years`, { years: value }, count)
  return i18n.global.t(`${DATES}.${kind}.${unit}`, { n: value }, count)
}

// A number of years for tight spaces: "66 Ma", "4.5 Ga", "12 ka", "500 years".
function shortSpan(years: number): string {
  const { t } = i18n.global
  if (years >= 1e9) return t(`${DATES}.short.billion`, { n: amountLabel(years / 1e9) })
  if (years >= 1e6) return t(`${DATES}.short.million`, { n: amountLabel(years / 1e6) })
  if (years >= 1e3) return t(`${DATES}.short.thousand`, { n: amountLabel(years / 1e3) })
  return t(`${DATES}.short.years`, { years: grouped(years) }, years)
}

// How long ago a year was, counted from PRESENT. Long: "66 million years ago",
// "12,000 years ago". Short: "66 Ma", "12 ka", for tight spaces such as the date bar.
// Years after PRESENT read "in 1 million years", or "+1 Ma".
export function agoLabel(year: number, short = false): string {
  const ago = PRESENT - year
  if (ago === 0) return i18n.global.t(`${DATES}.present`)
  if (short) return ago < 0 ? `+${shortSpan(-ago)}` : shortSpan(ago)
  const { unit, value, count } = spanUnit(Math.abs(ago))
  return spanText(ago < 0 ? 'in' : 'ago', unit, value, count)
}

// A date as people write it, as precise as it's known: "Mar 15, 44 BCE",
// "Mar 44 BCE", "3300 BCE", "66 million years ago".
export function dateLabel(date: TimelineDate): string {
  if (date.year < DEEP_TIME_YEAR) return agoLabel(date.year)
  const year = yearLabel(date.year)
  if (date.month === undefined) return year
  const month = monthName(date.month)
  return date.day === undefined
    ? i18n.global.t(`${DATES}.monthYear`, { month, year })
    : i18n.global.t(`${DATES}.dayMonthYear`, { month, day: date.day, year })
}

// The number and unit of a deep-time year, so a range can share the unit:
// { value: '230', unit: 'million' }.
function agoParts(year: number): { value: string; unit: SpanUnit; count: number } | null {
  const ago = PRESENT - year
  if (ago <= 0) return null
  return spanUnit(ago)
}

// A span from one date to another: "Oct 26 – Nov 24, 2026", "3300 BCE – 1200 BCE",
// "230–66 million years ago", or a single date when both read the same.
export function rangeLabel(start: TimelineDate, end: TimelineDate): string {
  const { t } = i18n.global
  if (start.year < DEEP_TIME_YEAR && end.year < DEEP_TIME_YEAR) {
    const from = agoParts(start.year)
    const to = agoParts(end.year)
    if (from && to && from.unit === to.unit && from.value !== to.value) {
      return spanText('ago', from.unit, `${from.value}–${to.value}`, Math.max(from.count, to.count))
    }
  }
  const sameYear = start.year === end.year && start.year >= DEEP_TIME_YEAR
  if (sameYear && start.day !== undefined && end.day !== undefined) {
    const year = yearLabel(start.year)
    const from = t(`${DATES}.monthDay`, { month: monthName(start.month!), day: start.day })
    const to = t(`${DATES}.monthDay`, { month: monthName(end.month!), day: end.day })
    return from === to
      ? t(`${DATES}.dayMonthYear`, { month: monthName(start.month!), day: start.day, year })
      : t(`${DATES}.sameYearRange`, { from, to, year })
  }
  const from = dateLabel(start)
  const to = dateLabel(end)
  return from === to ? from : `${from} – ${to}`
}

// -----------------------------------------------------------------------------
// The date form ("Edit dates")
// -----------------------------------------------------------------------------
// The browser's own date picker can't go before year 1, so the form has its own
// fields: an era (the calendar's two, such as CE and BCE, or years ago), then a year with
// an optional month and day, or for "years ago" an amount and a unit. Fields are kept as
// typed text.

export type FormEra = Era | 'ago'

// The units "years ago" can be given in, each with the translation key of its name.
export const AGO_UNITS = [
  { id: 'years', label: 'editorNote.timeline.form.units.years', factor: 1 },
  { id: 'thousand', label: 'editorNote.timeline.form.units.thousand', factor: 1e3 },
  { id: 'million', label: 'editorNote.timeline.form.units.million', factor: 1e6 },
  { id: 'billion', label: 'editorNote.timeline.form.units.billion', factor: 1e9 },
] as const

export type AgoUnit = (typeof AGO_UNITS)[number]['id']

export interface DateFields {
  era: FormEra
  // In one of the calendar's eras: the year as people write it ("44"), and the month and day as
  // numbers, or '' when not given.
  year: string
  month: string
  day: string
  // Years ago: how many, in `unit`.
  amount: string
  unit: AgoUnit
}

function agoUnitFor(years: number): (typeof AGO_UNITS)[number] {
  if (years >= 1e9) return AGO_UNITS[3]
  if (years >= 1e6) return AGO_UNITS[2]
  if (years >= 1e4) return AGO_UNITS[1]
  return AGO_UNITS[0]
}

// The form's fields for a date, in `era`, or in the era its label uses.
export function dateToFields(date: TimelineDate, era?: FormEra): DateFields {
  const written = eraYear(date.year)
  const shown = era ?? (date.year < DEEP_TIME_YEAR ? 'ago' : written.era)
  const fields: DateFields = { era: shown, year: '', month: '', day: '', amount: '', unit: 'years' }
  if (shown === 'ago') {
    const years = Math.max(0, PRESENT - date.year)
    const unit = agoUnitFor(years)
    fields.amount = amount(years / unit.factor)
    fields.unit = unit.id
    return fields
  }
  fields.year = String(written.year)
  if (date.month !== undefined) fields.month = String(date.month)
  if (date.day !== undefined) fields.day = String(date.day)
  return fields
}

// Reads typed numbers, allowing thousands separators: "12,000" is 12000.
function typedNumber(text: string): number {
  const cleaned = text.replace(/[,\s_']/g, '')
  return cleaned === '' ? NaN : Number(cleaned)
}

// The astronomical year of a typed one ("44", "12,026", or "12.026" as German writes it),
// or null while the fields have none.
export function typedYear(fields: DateFields): number | null {
  if (fields.era === 'ago') return null
  const text = fields.year.trim()
  const typed = typedNumber(/^\d{1,3}(\.\d{3})+$/.test(text) ? text.replaceAll('.', '') : text)
  return Number.isInteger(typed) && typed >= 1 ? yearOfEra(fields.era, typed) : null
}

// The typed year in the academic Gregorian calendar ("2026 CE"), for a calendar that counts
// years differently: a year typed in the wrong one (2026 for 12,026 HE) stands out. ''
// when there's nothing to compare.
export function gregorianHint(fields: DateFields): string {
  const year = typedYear(fields)
  if (year === null || toCalendarYear(year) === year) return ''
  const written = eraYear(year, 'gregorian-academic')
  return withMarker(yearNumber(written.year), written.era, 'gregorian-academic')
}

// The date the form's fields describe, or what's wrong with them.
export function fieldsToDate(fields: DateFields): { date: TimelineDate } | { error: string } {
  const error = (key: string, values: Record<string, unknown> = {}) => ({ error: i18n.global.t(`editorNote.timeline.errors.${key}`, values) })
  if (fields.era === 'ago') {
    const value = typedNumber(fields.amount)
    const factor = AGO_UNITS.find((unit) => unit.id === fields.unit)?.factor ?? 1
    if (!Number.isFinite(value) || value <= 0) return error('agoAmount')
    const year = PRESENT - Math.round(value * factor)
    if (year < MIN_YEAR) return error('beforeBigBang')
    return { date: { year } }
  }
  const year = typedYear(fields)
  if (year === null) return error('yearFrom1')
  if (year < MIN_YEAR || year > MAX_YEAR) return error('yearOutOfRange')
  if (fields.month === '') return { date: { year } }
  const month = Number(fields.month)
  if (!Number.isInteger(month) || month < 1 || month > 12) return error('pickMonth')
  if (fields.day === '') return { date: { year, month } }
  const day = Number(fields.day)
  const last = daysInMonth(year, month)
  if (!Number.isInteger(day) || day < 1) return error('pickDay')
  if (day > last) return error('daysInMonth', { month: monthName(month, 'long'), year: yearLabel(year), days: last })
  return { date: { year, month, day } }
}

// The fields after switching era. Between the calendar's own two the typed year stays (it was
// most likely just the wrong era); to and from "years ago" the date is converted.
export function switchEra(fields: DateFields, era: FormEra): DateFields {
  if (era === fields.era) return fields
  if (era !== 'ago' && fields.era !== 'ago') return { ...fields, era }
  const read = fieldsToDate(fields)
  if ('error' in read) return { ...fields, era }
  if (era === 'ago') return dateToFields(read.date, 'ago')
  // From years ago, the year itself says which era it's in.
  return dateToFields(read.date, eraYear(read.date.year).era)
}
