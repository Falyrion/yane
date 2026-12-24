import { ref } from 'vue'
import { i18n } from '@/shared/i18n'

// ---------------------------------------------------------------------------
// Calendars: how the app counts and names years
// ---------------------------------------------------------------------------
// Only what's shown depends on the calendar. The app stores and computes with
// astronomical years: year 0 is 1 BC, -43 is 44 BC. A calendar here shares the
// Gregorian months and days and differs in two ways:
//
//   - the year it counts from, as an offset to the astronomical year;
//   - the names of its two eras, before and after its year 1. None has a year 0.
//
// A calendar with months of its own (Hebrew, Islamic) doesn't fit this: a stored
// year or month covers a whole Gregorian one, which isn't one of its own.
//
// The pick is saved outside this module (see the settings feature's
// dateTimePrefsStore), which sets it here. It is reactive: a text built in a template or
// a computed follows a change.

//  - gregorian-academic: 44 BCE, 2026
//  - gregorian-traditional: 44 BC, 2026
//  - human-era: 9957 HE, 12,026 HE
export const CALENDARS = ['gregorian-academic', 'gregorian-traditional', 'human-era'] as const
export type Calendar = (typeof CALENDARS)[number]

export const DEFAULT_CALENDAR: Calendar = 'gregorian-academic'

// Before or after the calendar's year 1.
export type Era = 'before' | 'after'

interface CalendarRules {
  // Added to an astronomical year.
  offset: number
  // The eras' markers, as keys of shared.calendar.markers.
  markers: Record<Era, string>
  // Whether years after year 1 are marked too. Otherwise only the ones before are, as
  // "2026" can't be mistaken.
  marksAfter: boolean
}

const RULES: Record<Calendar, CalendarRules> = {
  'gregorian-academic': { offset: 0, markers: { before: 'bce', after: 'ce' }, marksAfter: false },
  'gregorian-traditional': { offset: 0, markers: { before: 'bc', after: 'ad' }, marksAfter: false },
  'human-era': { offset: 10_000, markers: { before: 'bhe', after: 'he' }, marksAfter: true },
}

// The calendar in use.
export const calendar = ref<Calendar>(DEFAULT_CALENDAR)

export function isCalendar(value: unknown): value is Calendar {
  return CALENDARS.some((id) => id === value)
}

// An astronomical year counted from the calendar's start, still with a year 0: 2026 is
// 12026 in the Human Era. For arithmetic; eraYear has the year people write.
export function toCalendarYear(year: number, id: Calendar = calendar.value): number {
  return year + RULES[id].offset
}

export function fromCalendarYear(year: number, id: Calendar = calendar.value): number {
  return year - RULES[id].offset
}

// An astronomical year as people write it: -43 is 44 in the era before (44 BC).
export function eraYear(year: number, id: Calendar = calendar.value): { era: Era; year: number } {
  const counted = toCalendarYear(year, id)
  return counted >= 1 ? { era: 'after', year: counted } : { era: 'before', year: 1 - counted }
}

// The astronomical year of a written one, from 1 up.
export function yearOfEra(era: Era, year: number, id: Calendar = calendar.value): number {
  return fromCalendarYear(era === 'after' ? year : 1 - year, id)
}

// An era's marker: "BC".
export function eraMarker(era: Era, id: Calendar = calendar.value): string {
  return i18n.global.t(`shared.calendar.markers.${RULES[id].markers[era]}`)
}

// A year or date followed by its era's marker: "44 BC".
export function withMarker(text: string, era: Era, id: Calendar = calendar.value): string {
  return i18n.global.t('shared.calendar.marked', { date: text, marker: eraMarker(era, id) })
}

// The same, but without a marker where the calendar leaves it out: "44 BC", "2026".
export function withEra(text: string, era: Era, id: Calendar = calendar.value): string {
  return era === 'before' || RULES[id].marksAfter ? withMarker(text, era, id) : text
}
