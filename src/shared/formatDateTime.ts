import { i18n } from '@/shared/i18n'

// A time (Unix milliseconds) as the app's language writes a date and time, always with the
// 24-hour clock.
export function formatDateTime(time: number): string {
  return new Date(time).toLocaleString(i18n.global.locale.value, { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })
}
