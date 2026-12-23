import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// The app's files, as { path: text }, the folders the WebView made, and a stand-in for the
// Rust workspace commands: the workspaces' databases by root (holding their names), the
// roots another app instance has open, and the open one.
const files = vi.hoisted(() => new Map<string, string>())
const dirs = vi.hoisted(() => new Set<string>())
const rust = vi.hoisted(() => ({
  databases: new Map<string, string>(),
  lockedElsewhere: new Set<string>(),
  tooNew: new Set<string>(),
  // Damaged databases by root, with the backup Rust offers (or null), and whether
  // restoring it fails.
  damaged: new Map<string, { name: string; createdAt: number } | null>(),
  restoreFails: false,
  backups: [] as { parent: string; withFiles: boolean }[],
  risky: new Map<string, unknown>(),
  open: null as string | null,
  calls: [] as string[],
}))

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '26.12.0' }))
// The folder the next picker returns, null when it's cancelled.
const dialog = vi.hoisted(() => ({ picked: null as string | null }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => dialog.picked }))
vi.mock('@tauri-apps/api/path', () => ({
  appConfigDir: async () => '/config',
  documentDir: async () => '/documents',
  join: async (...parts: string[]) => parts.join('/'),
}))
// The WebView's scope never reaches into .yane, as set_notes_root grants it.
const reachable = vi.hoisted(() => (path: string) => {
  if (path.includes('/.yane')) throw new Error(`forbidden path: ${path}`)
})
vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: async (path: string) => {
    reachable(path)
    const text = files.get(path)
    if (text === undefined) throw new Error('no such file')
    return text
  },
  writeTextFile: async (path: string, text: string) => {
    reachable(path)
    files.set(path, text)
  },
  mkdir: async (path: string) => {
    reachable(path)
    dirs.add(path)
  },
  // A workspace's folder exists while the stand-in holds its database.
  exists: async (path: string) => {
    reachable(path)
    return files.has(path) || dirs.has(path) || rust.databases.has(path)
  },
  readDir: async (path: string) => {
    reachable(path)
    return []
  },
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args: Record<string, string> & { withFiles?: boolean }) => {
    rust.calls.push(command)
    switch (command) {
      case 'set_notes_root':
        return undefined
      case 'is_workspace':
        return rust.databases.has(args.root)
      case 'create_workspace':
        if (rust.databases.has(args.root)) throw { code: 'already-exists' }
        rust.databases.set(args.root, args.name)
        return undefined
      case 'open_workspace': {
        const name = rust.databases.get(args.root)
        if (name === undefined) throw { code: 'not-a-workspace' }
        if (rust.lockedElsewhere.has(args.root)) throw { code: 'locked' }
        if (rust.tooNew.has(args.root)) throw { code: 'too-new', found: 9, supported: 1 }
        if (rust.damaged.has(args.root)) throw { code: 'damaged', backup: rust.damaged.get(args.root) }
        rust.open = args.root
        return { name }
      }
      case 'restore_backup':
        if (rust.lockedElsewhere.has(args.root)) throw { code: 'locked' }
        if (rust.restoreFails) throw { code: 'failed', message: 'the backup is damaged as well' }
        if (rust.damaged.get(args.root)?.name !== args.backup) throw { code: 'invalid-input', message: 'no such backup' }
        rust.damaged.delete(args.root)
        return undefined
      case 'backup_workspace':
        if (rust.open === null) throw { code: 'none-open' }
        if (args.parent.startsWith(rust.open)) throw { code: 'invalid-input', message: 'inside the workspace' }
        rust.backups.push({ parent: args.parent, withFiles: args.withFiles ?? false })
        return `${args.parent}/backup`
      case 'check_workspace_location':
        return rust.risky.get(args.path) ?? null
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
  dirs.clear()
  rust.databases.clear()
  rust.lockedElsewhere.clear()
  rust.tooNew.clear()
  rust.damaged.clear()
  rust.restoreFails = false
  rust.backups = []
  dialog.picked = null
  rust.risky.clear()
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
    expect([...dirs].filter((dir) => dir.startsWith('/a')), 'no folder is made in it').toEqual([])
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

describe('a damaged database', () => {
  // 2026-12-21 08:30 UTC.
  const BACKUP = { name: 'workspace-2026-12-21-083000.db', createdAt: Date.UTC(2026, 11, 21, 8, 30) }

  it('is reported with the backup that can take its place, and restoring it opens the workspace', async () => {
    rust.databases.set('/a', 'A')
    rust.damaged.set('/a', BACKUP)
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store, ready } = await start()
    expect(ready).toBe(false)
    expect(store.unavailable).toEqual({ workspace: { path: '/a', name: 'A' }, problem: { code: 'damaged', backup: BACKUP } })

    expect(await store.restoreBackup()).toEqual({ kind: 'opened' })
    expect(rust.open).toBe('/a')
    expect(store.path).toBe('/a')
    expect(store.unavailable).toBeNull()
    expect(savedConfig().activePath).toBe('/a')
  })

  it('keeps the notice when the backup can\'t be restored, saying why', async () => {
    rust.databases.set('/a', 'A')
    rust.damaged.set('/a', BACKUP)
    rust.restoreFails = true
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store } = await start()
    const outcome = await store.restoreBackup()
    expect(outcome).toEqual({ kind: 'error', message: expect.stringContaining('the backup is damaged as well') })
    expect(store.path).toBeNull()
    expect(store.unavailable?.problem.code).toBe('damaged')
  })

  it('isn\'t restored while another instance has the workspace open', async () => {
    rust.databases.set('/a', 'A')
    rust.damaged.set('/a', BACKUP)
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store } = await start()
    rust.lockedElsewhere.add('/a')
    const outcome = await store.restoreBackup()
    expect(outcome).toEqual({ kind: 'error', message: expect.stringContaining('open in another window') })
  })

  it('offers nothing to restore without a backup', async () => {
    rust.databases.set('/a', 'A')
    rust.damaged.set('/a', null)
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store } = await start()
    expect(store.unavailable?.problem).toEqual({ code: 'damaged', backup: null })
    expect(await store.restoreBackup()).toEqual({ kind: 'not-opened' })
    expect(rust.calls).not.toContain('restore_backup')
  })

  it('in a picked folder is named in the notice, so its backup can be restored', async () => {
    rust.databases.set('/a', 'A')
    rust.databases.set('/b', 'B')
    rust.damaged.set('/b', BACKUP)
    saveConfig('/a', [{ path: '/a', name: 'A' }])
    const { store } = await start()

    dialog.picked = '/b'
    expect(await store.openExisting()).toEqual({ kind: 'damaged' })
    expect(store.path).toBe('/a')
    expect(store.unavailable).toEqual({ workspace: { path: '/b', name: 'b' }, problem: { code: 'damaged', backup: BACKUP } })

    expect(await store.restoreBackup()).toEqual({ kind: 'opened' })
    expect(store.path).toBe('/b')
    expect(store.activeName).toBe('B')
  })
})

describe('backing up', () => {
  it('backs the open workspace up into a picked folder', async () => {
    rust.databases.set('/a', 'A')
    saveConfig('/a', [{ path: '/a', name: 'A' }])
    const { store } = await start()

    expect(await store.backUp(true)).toEqual({ kind: 'cancelled' })
    expect(rust.calls).not.toContain('backup_workspace')

    dialog.picked = '/elsewhere'
    expect(await store.backUp(false)).toEqual({ kind: 'saved', folder: '/elsewhere/backup' })
    expect(rust.backups).toEqual([{ parent: '/elsewhere', withFiles: false }])
  })

  it('says why a backup failed', async () => {
    rust.databases.set('/a', 'A')
    saveConfig('/a', [{ path: '/a', name: 'A' }])
    const { store } = await start()

    dialog.picked = '/a/media'
    expect(await store.backUp(true)).toEqual({ kind: 'error', message: expect.stringContaining('inside the workspace') })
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
    // The WebView makes the folder; .yane and the database are Rust's.
    expect([...dirs].filter((dir) => dir.startsWith('/documents'))).toEqual(['/documents/My notes'])
    expect(files.get('/documents/My notes/README.txt')).not.toContain('notes/')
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

describe('location warning', () => {
  // The check runs in the background: let it finish.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('notes a risky saved workspace at startup, without the toast', async () => {
    rust.databases.set('/a', 'A')
    rust.risky.set('/a', { kind: 'cloud', service: 'OneDrive' })
    saveConfig('/a', [{ path: '/a', name: 'A' }])

    const { store } = await start()
    await settle()
    expect(store.locationRisk).toEqual({ kind: 'cloud', service: 'OneDrive' })
    expect(store.locationNotice).toBe(false)
  })

  it('shows the toast after switching to a risky workspace, and drops it on the way back', async () => {
    rust.databases.set('/a', 'A')
    rust.databases.set('/b', 'B')
    rust.risky.set('/b', { kind: 'network' })
    saveConfig('/a', [{ path: '/a', name: 'A' }, { path: '/b', name: 'B' }])
    const { store } = await start()
    await settle()
    expect(store.locationRisk).toBeNull()

    await store.switchTo('/b')
    await settle()
    expect(store.locationRisk).toEqual({ kind: 'network' })
    expect(store.locationNotice).toBe(true)

    store.closeLocationNotice()
    expect(store.locationNotice).toBe(false)
    expect(store.locationRisk).toEqual({ kind: 'network' })

    await store.switchTo('/a')
    await settle()
    expect(store.locationRisk).toBeNull()
  })

  it('shows no toast for a new workspace, which was warned about before', async () => {
    rust.risky.set('/documents/Notes', { kind: 'cloud', service: 'Dropbox' })
    const { store } = await start()

    await store.create('/documents', 'Notes')
    await settle()
    expect(store.locationRisk).toEqual({ kind: 'cloud', service: 'Dropbox' })
    expect(store.locationNotice).toBe(false)
  })

  it('checks a folder before a workspace is created in it', async () => {
    rust.risky.set('/cloud', { kind: 'cloud', service: 'Dropbox' })
    const { store } = await start()
    expect(await store.folderRisk('/cloud')).toEqual({ kind: 'cloud', service: 'Dropbox' })
    expect(await store.folderRisk('/local')).toBeNull()
  })
})
