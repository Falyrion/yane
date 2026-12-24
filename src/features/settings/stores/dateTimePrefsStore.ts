import { defineStore } from 'pinia'
import { currentDateTimeFormats, saveDateTimeFormats } from '@/features/workspace'
import {
  DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, dateFormat, isDateFormat, isTimeFormat, timeFormat,
  type DateFormat, type TimeFormat,
} from '@/shared/time/dateTime'
import { DEFAULT_CALENDAR, calendar, isCalendar, type Calendar } from '@/shared/time/calendar'

// How the app writes dates and times (see dateTime and calendar in shared/time, which hold
// the formats and the calendar in use). Like the language they are in
// $APPCONFIG/config.json rather than in a workspace's settings: they apply to the whole
// app, and are needed when a workspace can't be opened (the message about a damaged one
// names its backup's date).
export const useDateTimePrefsStore = defineStore('dateTimePrefs', () => {
  // Apply the saved formats. Must run after the workspace store's load(), which reads
  // config.json. A format or calendar the app doesn't know counts
  // as no pick.
  function load() {
    const saved = currentDateTimeFormats()
    dateFormat.value = isDateFormat(saved.dateFormat) ? saved.dateFormat : DEFAULT_DATE_FORMAT
    timeFormat.value = isTimeFormat(saved.timeFormat) ? saved.timeFormat : DEFAULT_TIME_FORMAT
    calendar.value = isCalendar(saved.calendar) ? saved.calendar : DEFAULT_CALENDAR
  }

  async function save() {
    try {
      await saveDateTimeFormats({ dateFormat: dateFormat.value, timeFormat: timeFormat.value, calendar: calendar.value })
    } catch (err) {
      console.error('[config.json] failed to save the date and time formats:', err)
    }
  }

  async function setDateFormat(value: DateFormat) {
    dateFormat.value = value
    await save()
  }

  async function setTimeFormat(value: TimeFormat) {
    timeFormat.value = value
    await save()
  }

  async function setCalendar(value: Calendar) {
    calendar.value = value
    await save()
  }

  return { dateFormat, timeFormat, calendar, load, setDateFormat, setTimeFormat, setCalendar }
})
