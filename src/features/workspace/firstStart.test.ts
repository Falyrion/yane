import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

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

import { useRootPathStore } from './stores/rootPathStore'

const CONFIG = '/config/config.json'

// A fresh store, as after starting the app.
async function start() {
  setActivePinia(createPinia())
  const store = useRootPathStore()
  await store.load()
  return store
}

beforeEach(() => files.clear())

describe('firstStart', () => {
  it('is true only while there is no config.json at startup', async () => {
    const first = await start()
    expect(first.firstStart).toBe(true)
    expect(first.checkForUpdates).toBe(true)

    // Saving a setting writes the file, but this is still the first start.
    await first.setCheckForUpdates(true)
    expect(files.has(CONFIG)).toBe(true)
    expect(first.firstStart).toBe(true)

    expect((await start()).firstStart).toBe(false)
  })

  it('is false when the saved workspace is gone', async () => {
    files.set(CONFIG, JSON.stringify({ activePath: '/gone', workspaces: [{ path: '/gone', name: 'Gone' }] }))
    const store = await start()
    expect(store.missing?.path).toBe('/gone')
    expect(store.firstStart).toBe(false)
  })
})

describe('checkForUpdates', () => {
  it('stays off on the next start once turned off', async () => {
    await (await start()).setCheckForUpdates(false)
    expect((await start()).checkForUpdates).toBe(false)
  })
})
