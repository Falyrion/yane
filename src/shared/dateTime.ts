import { ref } from 'vue'

// ---------------------------------------------------------------------------
// Dates and times as text
// ---------------------------------------------------------------------------
// Every full date and time the app writes goes through here, in the format the user
// picked in Settings. Both formats are only digits (and AM/PM), so they read the same in
// every language.
//
// The picks are saved outside this module (see the settings feature's
// dateTimePrefsStore), which sets them here. They are reactive: a text built in a
// template or a computed follows a change.

//  - dmy: 24.12.2026
//  - mdy: 12/24/2026
//  - ymd: 2026-12-24 (ISO 8601)
export const DATE_FORMATS = ['dmy', 'mdy', 'ymd'] as const
export type DateFormat = (typeof DATE_FORMATS)[number]

//  - 24h: 15:04
//  - 12h: 3:04 PM
export const TIME_FORMATS = ['24h', '12h'] as const
export type TimeFormat = (typeof TIME_FORMATS)[number]

export const DEFAULT_DATE_FORMAT: DateFormat = 'dmy'
export const DEFAULT_TIME_FORMAT: TimeFormat = '24h'

// The formats in use.
export const dateFormat = ref<DateFormat>(DEFAULT_DATE_FORMAT)
export const timeFormat = ref<TimeFormat>(DEFAULT_TIME_FORMAT)

export function isDateFormat(value: unknown): value is DateFormat {
  return DATE_FORMATS.some((format) => format === value)
}

export function isTimeFormat(value: unknown): value is TimeFormat {
  return TIME_FORMATS.some((format) => format === value)
}

const pad = (value: number) => String(value).padStart(2, '0')

// The date of `time`, in local time.
export function formatDate(time: Date, format: DateFormat = dateFormat.value): string {
  const day = pad(time.getDate())
  const month = pad(time.getMonth() + 1)
  const year = time.getFullYear()
  switch (format) {
    case 'dmy': return `${day}.${month}.${year}`
    case 'mdy': return `${month}/${day}/${year}`
    case 'ymd': return `${year}-${month}-${day}`
  }
}

// The time of day of `time`, in local time. Midnight is 00:00 or 12:00 AM.
export function formatTime(time: Date, format: TimeFormat = timeFormat.value): string {
  const hours = time.getHours()
  const minutes = pad(time.getMinutes())
  if (format === '24h') return `${pad(hours)}:${minutes}`
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`
}

// Both: "24.12.2026, 15:04".
export function formatDateTime(time: Date): string {
  return `${formatDate(time)}, ${formatTime(time)}`
}
