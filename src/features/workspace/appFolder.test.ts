import { beforeEach, describe, expect, it, vi } from 'vitest'

// The folders that exist, and the watchers started on them.
interface Watcher {
  path: string
  recursive: boolean
  callback: (event: { paths: string[] }) => void
  stopped: boolean
}
const fs = vi.hoisted(() => ({ dirs: new Set<string>(), watchers: [] as Watcher[] }))

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@/shared/platform/desktopOnly', () => ({ showDesktopOnly: () => {} }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('./notesRoot', () => ({ getNotesRoot: () => '/root' }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => fs.dirs.has(path),
  watch: async (path: string, callback: Watcher['callback'], options: { recursive: boolean }) => {
    const watcher: Watcher = { path, recursive: options.recursive, callback, stopped: false }
    fs.watchers.push(watcher)
    return () => { watcher.stopped = true }
  },
}))

import { invoke } from '@tauri-apps/api/core'
import { appFolderPath, openAppFolder, openWorkspaceFolder, watchAppFolder } from './appFolder'

// The running watchers, as "path (recursive|flat)".
const running = () => fs.watchers.filter((w) => !w.stopped).map((w) => `${w.path} (${w.recursive ? 'recursive' : 'flat'})`)
const watcherOn = (path: string) => fs.watchers.find((w) => w.path === path && !w.stopped)!
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  fs.dirs.clear()
  fs.watchers = []
})

describe('appFolderPath', () => {
  it('is a folder at the workspace root', async () => {
    expect(await appFolderPath('themes')).toBe('/root/themes')
    expect(await appFolderPath('templates')).toBe('/root/templates')
  })
})

describe('openAppFolder', () => {
  it('asks Rust to open the folder at the root', async () => {
    await openAppFolder('templates')
    expect(invoke).toHaveBeenCalledWith('open_app_folder', { path: '/root/templates' })
  })
})

describe('openWorkspaceFolder', () => {
  it('asks Rust to open the root', async () => {
    await openWorkspaceFolder()
    expect(invoke).toHaveBeenCalledWith('open_workspace_folder', { path: '/root' })
  })
})

describe('watchAppFolder', () => {
  it('watches the root without its subfolders, and the folder with them', async () => {
    fs.dirs.add('/root/themes')
    const callback = vi.fn()
    await watchAppFolder('themes', callback)

    expect(running()).toEqual(['/root (flat)', '/root/themes (recursive)'])
    watcherOn('/root/themes').callback({ paths: ['/root/themes/dark.css'] })
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('ignores everything else at the root', async () => {
    fs.dirs.add('/root/themes')
    const callback = vi.fn()
    await watchAppFolder('themes', callback)

    watcherOn('/root').callback({ paths: ['/root/notes', '/root/.yane', '/root/templates', '/root/themes-old'] })
    await settle()
    expect(callback).not.toHaveBeenCalled()
    expect(fs.watchers).toHaveLength(2) // nothing restarted
  })

  it('starts watching the folder once it is created, and stops when it is removed', async () => {
    const callback = vi.fn()
    await watchAppFolder('themes', callback)
    expect(running()).toEqual(['/root (flat)'])

    fs.dirs.add('/root/themes')
    watcherOn('/root').callback({ paths: ['\\root\\Themes\\'] }) // any separators and case
    await settle()
    expect(callback).toHaveBeenCalledTimes(1)
    expect(running()).toEqual(['/root (flat)', '/root/themes (recursive)'])

    fs.dirs.delete('/root/themes')
    watcherOn('/root').callback({ paths: ['/root/themes'] })
    await settle()
    expect(callback).toHaveBeenCalledTimes(2)
    expect(running()).toEqual(['/root (flat)'])
  })

  it('stops both watchers, also one a pending restart would start', async () => {
    fs.dirs.add('/root/themes')
    const stop = await watchAppFolder('themes', () => {})

    watcherOn('/root').callback({ paths: ['/root/themes'] })
    stop()
    await settle()
    expect(running()).toEqual([])
  })
})
