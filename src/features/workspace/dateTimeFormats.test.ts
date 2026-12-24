import { beforeEach, describe, expect, it, vi } from 'vitest'

// The app's files, as { path: text }. Only config.json matters here.
const files = vi.hoisted(() => new Map<string, string>())

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '26.12.0' }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => undefined }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => null }))
vi.mock('@tauri-apps/api/path', () => ({
  appConfigDir: async () => '/config',
  documentDir: async () => '/documents',
  join: async (...parts: string[]) => parts.join('/'),
}))
vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: async (path: string) => {
    const text = files.get(path)
    if (text === undefined) throw new Error('no such file')
    return text
  },
  writeTextFile: async (path: string, text: string) => void files.set(path, text),
  mkdir: async () => undefined,
  exists: async (path: string) => files.has(path),
  readDir: async () => [],
}))

import { currentDateTimeFormats, initNotesRoot, saveDateTimeFormats, saveLanguage } from './notesRoot'

const CONFIG = '/config/config.json'

beforeEach(() => files.clear())

describe('date and time formats', () => {
  it('are none until picked, and kept for the next start', async () => {
    await initNotesRoot()
    expect(currentDateTimeFormats()).toEqual({ dateFormat: null, timeFormat: null, calendar: null })

    await saveDateTimeFormats({ dateFormat: 'mdy', timeFormat: '12h', calendar: 'human-era' })
    await initNotesRoot()
    expect(currentDateTimeFormats()).toEqual({ dateFormat: 'mdy', timeFormat: '12h', calendar: 'human-era' })
  })

  it('leave the rest of config.json as it is, and stay when that changes', async () => {
    const rest = { activePath: '/gone', workspaces: [{ path: '/gone', name: 'Gone' }], checkForUpdates: false }
    files.set(CONFIG, JSON.stringify(rest))
    await initNotesRoot()

    await saveDateTimeFormats({ dateFormat: 'mdy', timeFormat: '24h', calendar: 'human-era' })
    await saveLanguage('de')
    expect(JSON.parse(files.get(CONFIG)!)).toMatchObject({ ...rest, language: 'de', dateFormat: 'mdy', timeFormat: '24h', calendar: 'human-era' })
  })
})
