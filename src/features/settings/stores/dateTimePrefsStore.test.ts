import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The formats in config.json (see notesRoot in the workspace feature).
const config = vi.hoisted(() => ({ dateFormat: null as string | null, timeFormat: null as string | null }))

vi.mock('@/features/workspace', () => ({
  currentDateTimeFormats: () => ({ ...config }),
  saveDateTimeFormats: vi.fn(async (formats: object) => void Object.assign(config, formats)),
}))

import { saveDateTimeFormats } from '@/features/workspace'
import { formatDateTime } from '@/shared/dateTime'
import { useDateTimePrefsStore } from './dateTimePrefsStore'

const TIME = new Date(2026, 11, 24, 15, 4)

// A fresh store, as after starting the app.
function start() {
  setActivePinia(createPinia())
  const store = useDateTimePrefsStore()
  store.load()
  return store
}

beforeEach(() => {
  Object.assign(config, { dateFormat: null, timeFormat: null })
})

describe('dateTimePrefsStore', () => {
  it('starts with the day first and 24 hours', () => {
    const store = start()
    expect([store.dateFormat, store.timeFormat]).toEqual(['dmy', '24h'])
    expect(formatDateTime(TIME)).toBe('24.12.2026, 15:04')
  })

  it('applies a pick right away and keeps it on the next start', async () => {
    const store = start()
    await store.setDateFormat('mdy')
    expect(formatDateTime(TIME)).toBe('12/24/2026, 15:04')
    await store.setTimeFormat('12h')
    expect(formatDateTime(TIME)).toBe('12/24/2026, 3:04 PM')

    const next = start()
    expect([next.dateFormat, next.timeFormat]).toEqual(['mdy', '12h'])
  })

  it('falls back to the default for a format it does not know', () => {
    Object.assign(config, { dateFormat: 'ydm', timeFormat: '12h' })
    const store = start()
    expect([store.dateFormat, store.timeFormat]).toEqual(['dmy', '12h'])
  })

  it('keeps a pick for the session when it cannot be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(saveDateTimeFormats).mockRejectedValueOnce(new Error('disk full'))
    const store = start()
    await store.setDateFormat('mdy')
    expect(store.dateFormat).toBe('mdy')
  })
})
