import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The app's files, as { path: text }, and a stand-in for the Rust workspace commands:
// the workspaces' databases by root (holding their names), the roots another app
// instance has open, and the open one.
const files = vi.hoisted(() => new Map<string, string>())
const rust = vi.hoisted(() => ({
  databases: new Map<string, string>(),
  lockedElsewhere: new Set<string>(),
  tooNew: new Set<string>(),
  open: null as string | null,
  calls: [] as string[],
}))

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '26.12.0' }))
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
  // A workspace's database counts as a file while the stand-in holds it.
  exists: async (path: string) =>
    files.has(path) || [...rust.databases.keys()].some((root) => path === root || path === `${root}/.yane/workspace.db`),
  readDir: async () => [],
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args: Record<string, string>) => {
    rust.calls.push(command)
    switch (command) {
      case 'set_notes_root':
        return undefined
      case 'create_workspace':
        if (rust.databases.has(args.root)) throw { code: 'already-exists' }
        rust.databases.set(args.root, args.name)
        return undefined
      case 'open_workspace': {
        const name = rust.databases.get(args.root)
        if (name === undefined) throw { code: 'not-a-workspace' }
        if (rust.lockedElsewhere.has(args.root)) throw { code: 'locked' }
        if (rust.tooNew.has(args.root)) throw { code: 'too-new', found: 9, supported: 1 }
        rust.open = args.root
        return { name }
      }
      case 'rename_workspace':
        if (rust.open === null) throw { code: 'none-open' }
        rust.databases.set(rust.open, args.name)
        return undefined
      default:
        throw new Error(`unexpected command ${command}`)
    }
  },
}))

import { useRootPathStore } from './stores/rootPathStore'

const CONFIG = '/config/config.json'

function saveConfig(activePath: string | null, workspaces: { path: string; name: string }[]) {
  files.set(CONFIG, JSON.stringify({ activePath, workspaces }))
}

function savedConfig(): { activePath: string | null; workspaces: { path: string; name: string }[] } {
  return JSON.parse(files.get(CONFIG) ?? 'null')
}

// A fresh store, as after starting the app.
async function start() {
  setActivePinia(createPinia())
  const store = useRootPathStore()
  const ready = await store.load()
  return { store, ready }
}

beforeEach(() => {
  files.clear()
  rust.databases.clear()
  rust.lockedElsewhere.clear()
  rust.tooNew.clear()
  rust.open = null
  rust.calls = []
})

describe('startup', () => {
  it('opens the saved workspace under the name its database holds', async () => {
    rust.databases.set('/a', 'Renamed elsewhere')
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store, ready } = await start()
    expect(ready).toBe(true)
    expect(rust.open).toBe('/a')
    expect(store.activeName).toBe('Renamed elsewhere')
    expect(savedConfig().workspaces).toEqual([{ path: '/a', name: 'Renamed elsewhere' }])
  })

  it('reports a saved workspace that another instance has open, without activating it', async () => {
    rust.databases.set('/a', 'A')
    rust.lockedElsewhere.add('/a')
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store, ready } = await start()
    expect(ready).toBe(false)
    expect(store.path).toBeNull()
    expect(store.missing).toBeNull()
    expect(store.unavailable).toEqual({ workspace: { path: '/a', name: 'A' }, problem: { code: 'locked' } })
  })

  it('reports a workspace saved by a newer version', async () => {
    rust.databases.set('/a', 'A')
    rust.tooNew.add('/a')
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store } = await start()
    expect(store.unavailable?.problem).toEqual({ code: 'too-new' })
  })

  it('reports a folder without a database as missing', async () => {
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store } = await start()
    expect(store.missing?.path).toBe('/a')
    expect(store.unavailable).toBeNull()
    expect(rust.calls).not.toContain('open_workspace')
  })
})

describe('switching', () => {
  it('keeps the active workspace when the other one is open elsewhere, then switches once it is free', async () => {
    rust.databases.set('/a', 'A')
    rust.databases.set('/b', 'B')
    rust.lockedElsewhere.add('/b')
    saveConfig('/a', [{ path: '/a', name: 'A' }, { path: '/b', name: 'B' }])
    const { store } = await start()

    expect(await store.switchTo('/b')).toBe(false)
    expect(store.path).toBe('/a')
    expect(rust.open).toBe('/a')
    expect(store.unavailable?.workspace.path).toBe('/b')
    expect(savedConfig().activePath).toBe('/a')

    rust.lockedElsewhere.delete('/b')
    expect(await store.switchTo('/b')).toBe(true)
    expect(store.path).toBe('/b')
    expect(store.unavailable).toBeNull()
    expect(savedConfig().activePath).toBe('/b')
  })

  it('removing the unavailable workspace from the list clears its notice', async () => {
    rust.databases.set('/a', 'A')
    rust.lockedElsewhere.add('/a')
    saveConfig('/a', [{ path: '/a', name: 'A' }])
    const { store } = await start()

    await store.remove('/a')
    expect(store.unavailable).toBeNull()
    expect(store.workspaces).toEqual([])
  })
})

describe('creating and renaming', () => {
  it('creates the database with the name, then opens the workspace', async () => {
    const { store } = await start()

    const outcome = await store.create('/documents', ' My notes ')
    expect(outcome.kind).toBe('created')
    expect(rust.databases.get('/documents/My notes')).toBe('My notes')
    expect(rust.calls.indexOf('create_workspace')).toBeLessThan(rust.calls.indexOf('open_workspace'))
    expect(store.path).toBe('/documents/My notes')
    expect(files.has('/documents/My notes/README.txt')).toBe(true)
  })

  it('refuses a folder that already holds a workspace', async () => {
    rust.databases.set('/documents/Notes', 'Notes')
    const { store } = await start()

    const outcome = await store.create('/documents', 'Notes')
    expect(outcome.kind).toBe('error')
    expect(rust.calls).not.toContain('create_workspace')
  })

  it('renames the workspace in its database and in the list', async () => {
    rust.databases.set('/a', 'A')
    saveConfig('/a', [{ path: '/a', name: 'A' }])
    const { store } = await start()

    expect(await store.rename('Better')).toBeNull()
    expect(rust.databases.get('/a')).toBe('Better')
    expect(store.activeName).toBe('Better')
    expect(savedConfig().workspaces).toEqual([{ path: '/a', name: 'Better' }])
  })
})
