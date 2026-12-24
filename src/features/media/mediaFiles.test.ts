import { beforeEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ tauri: true }))

vi.mock('@/shared/platform', () => ({ isTauri: () => platform.tauri }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root' }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (path: string) => `asset://${path}` }))
vi.mock('@/shared/platform/reveal', () => ({ revealInExplorer: vi.fn() }))
vi.mock('@/shared/platform/desktopOnly', () => ({ showDesktopOnly: vi.fn() }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  copyFile: vi.fn(),
  exists: vi.fn(),
  mkdir: vi.fn(),
  remove: vi.fn(),
  rename: vi.fn(),
  writeFile: vi.fn(),
}))

import { copyFile, exists, mkdir, remove, rename, writeFile } from '@tauri-apps/plugin-fs'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, splitMediaName } from '@/features/storage'
import { revealInExplorer } from '@/shared/platform/reveal'
import { showDesktopOnly } from '@/shared/platform/desktopOnly'
import { exportMediaFile, importMediaFile, mediaUrl, revealMediaFile, storeMedia } from './mediaFiles'

const IMG = '00000000-0000-4000-8000-000000000001'
const BYTES = new Uint8Array([1, 2, 3])

// What happened on the fake disk, in order.
let disk: string[]
let store: MemoryWorkspaceStore

beforeEach(() => {
  platform.tauri = true
  disk = []
  vi.mocked(mkdir).mockReset().mockImplementation(async (path) => { disk.push(`mkdir ${path}`) })
  vi.mocked(writeFile).mockReset().mockImplementation(async (path) => { disk.push(`write ${path}`) })
  vi.mocked(rename).mockReset().mockImplementation(async (from, to) => { disk.push(`rename ${from} ${to}`) })
  vi.mocked(remove).mockReset().mockImplementation(async (path) => { disk.push(`remove ${path}`) })
  vi.mocked(copyFile).mockReset().mockImplementation(async (from, to) => { disk.push(`copy ${from} ${to}`) })
  vi.mocked(exists).mockReset().mockResolvedValue(false)
  vi.mocked(revealInExplorer).mockReset()
  vi.mocked(showDesktopOnly).mockReset()
  store = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(store)
})

// Whether the store takes `name` as a banner, which it only does for a registered image.
async function isRegisteredImage(name: string): Promise<boolean> {
  const page = await store.createPage({
    uuid: crypto.randomUUID(), type: 'note', title: 't', parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [],
  })
  return store.updatePageMeta(page!.uuid, { banner: { file: name, offsetY: 0 } }).then(() => true, () => false)
}

describe('storeMedia', () => {
  it('writes the file in full before registering it, under a fresh uuid', async () => {
    const register = store.registerMedia.bind(store)
    vi.spyOn(store, 'registerMedia').mockImplementation(async (media) => {
      disk.push(`register ${media.uuid}.${media.ext}`)
      return register(media)
    })
    const name = await storeMedia('image', BYTES, 'webp')

    const parts = splitMediaName(name)
    expect(parts?.ext).toBe('webp')
    const path = `root/media/images/${name}`
    expect(disk).toEqual([
      'mkdir root/media/images',
      `write ${path}.tmp`,
      `rename ${path}.tmp ${path}`,
      `register ${name}`,
    ])
    expect(writeFile).toHaveBeenCalledWith(`${path}.tmp`, BYTES)
    expect(await isRegisteredImage(name)).toBe(true)
  })

  it('puts each kind in its own folder', async () => {
    await storeMedia('pdf', BYTES, 'pdf')
    await storeMedia('html', BYTES, 'html')
    expect(disk.filter((step) => step.startsWith('mkdir'))).toEqual(['mkdir root/media/pdf', 'mkdir root/media/html'])
  })

  it('deletes the file again when the store will not take it', async () => {
    vi.spyOn(store, 'registerMedia').mockRejectedValueOnce(new Error('database locked'))
    await expect(storeMedia('image', BYTES, 'webp')).rejects.toThrow('database locked')
    expect(disk.at(-1)).toMatch(/^remove root\/media\/images\/[0-9a-f-]{36}\.webp$/)
  })

  it('registers with the store active when it started, even after a switch', async () => {
    const first = store
    let release!: () => void
    vi.mocked(writeFile).mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve() }))
    const saving = storeMedia('image', BYTES, 'webp')
    await vi.waitFor(() => expect(release).toBeDefined())
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    release()
    const name = await saving

    store = first
    expect(await isRegisteredImage(name)).toBe(true)
  })

  it('keeps the bytes as a blob URL outside Tauri, registered all the same', async () => {
    platform.tauri = false
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/x')

    const name = await storeMedia('image', BYTES, 'webp', 'image/webp')
    expect(splitMediaName(name)).not.toBeNull()
    expect(await mediaUrl('image', name)).toBe('blob:http://localhost/x')
    expect(await isRegisteredImage(name)).toBe(true)
    expect(disk).toEqual([])

    createObjectURL.mockRestore()
  })
})

describe('importMediaFile', () => {
  it('copies a media file in under its own name and registers it', async () => {
    const name = await importMediaFile('image', `templates/plan/images/${IMG}.webp`)

    const path = `root/media/images/${IMG}.webp`
    expect(name).toBe(`${IMG}.webp`)
    expect(disk).toEqual([
      'mkdir root/media/images',
      `copy templates/plan/images/${IMG}.webp ${path}.tmp`,
      `rename ${path}.tmp ${path}`,
    ])
    expect(await isRegisteredImage(name)).toBe(true)
  })

  it('keeps a file of that name that is there already', async () => {
    vi.mocked(exists).mockResolvedValue(true)
    expect(await importMediaFile('image', `templates/plan/images/${IMG}.webp`)).toBe(`${IMG}.webp`)
    expect(disk).toEqual([])
    expect(await isRegisteredImage(`${IMG}.webp`)).toBe(true)
  })

  it('gives any other file a new uuid, keeping its extension', async () => {
    const name = await importMediaFile('image', 'templates\\plan\\banner.PNG')
    expect(splitMediaName(name)?.ext).toBe('png')
    expect(disk[1]).toBe(`copy templates\\plan\\banner.PNG root/media/images/${name}.tmp`)
  })
})

describe('exportMediaFile', () => {
  it('copies a media file to the target', async () => {
    await exportMediaFile('pdf', `${IMG}.pdf`, 'out/pdf/a.pdf')
    expect(disk).toEqual([`copy root/media/pdf/${IMG}.pdf out/pdf/a.pdf`])
  })
})

describe('revealMediaFile', () => {
  it('shows the file in the file explorer', async () => {
    await revealMediaFile('html', `${IMG}.html`)
    expect(revealInExplorer).toHaveBeenCalledExactlyOnceWith(`root/media/html/${IMG}.html`)
  })

  it('only logs when the OS refuses', async () => {
    vi.mocked(revealInExplorer).mockRejectedValueOnce(new Error('gone'))
    const warn = vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
    await expect(revealMediaFile('html', `${IMG}.html`)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledOnce()
  })

  it('says it needs the desktop app outside Tauri', async () => {
    platform.tauri = false
    await revealMediaFile('html', `${IMG}.html`)
    expect(showDesktopOnly).toHaveBeenCalledOnce()
    expect(revealInExplorer).not.toHaveBeenCalled()
  })
})

describe('mediaUrl', () => {
  it('loads a file through the asset protocol', async () => {
    expect(await mediaUrl('image', `${IMG}.webp`)).toBe(`asset://root/media/images/${IMG}.webp`)
  })

  it('has no URL for a file the browser demo never stored', async () => {
    platform.tauri = false
    expect(await mediaUrl('image', `${IMG}.webp`)).toBe('')
  })
})
