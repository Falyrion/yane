import { beforeEach, describe, expect, it, vi } from 'vitest'

// An in-memory filesystem standing in for plugin-fs: files by path, and the folders there are.
const fs = vi.hoisted(() => ({
  files: new Map<string, string>(),
  dirs: new Set<string>(),
}))

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root' }))
// Reached through the media feature. Its index holds components this test can't load.
vi.mock('@/features/settings', () => ({ currentSettings: () => ({ optimizeImages: false }) }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => {
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'))
  const write = (path: string, text: string) => {
    if (!fs.dirs.has(parentOf(path))) throw new Error(`no such directory: ${parentOf(path)}`)
    fs.files.set(path, text)
  }
  return {
    readTextFile: async (path: string) => {
      const text = fs.files.get(path)
      if (text === undefined) throw new Error(`not found: ${path}`)
      return text
    },
    writeTextFile: vi.fn(async (path: string, text: string) => write(path, text)),
    rename: async (from: string, to: string) => {
      write(to, fs.files.get(from)!)
      fs.files.delete(from)
    },
    exists: async (path: string) => fs.files.has(path) || fs.dirs.has(path),
    mkdir: async (path: string) => {
      for (let dir = path; dir.includes('/'); dir = parentOf(dir)) fs.dirs.add(dir)
    },
    copyFile: vi.fn(async (from: string, to: string) => {
      const text = fs.files.get(from)
      if (text === undefined) throw new Error(`not found: ${from}`)
      write(to, text)
    }),
    readDir: async (path: string) => {
      if (!fs.dirs.has(path)) throw new Error(`not found: ${path}`)
      const within = (entry: string) => entry.startsWith(`${path}/`) && !entry.slice(path.length + 1).includes('/')
      const entry = (full: string, isFile: boolean) => ({ name: full.slice(path.length + 1), isFile, isDirectory: !isFile, isSymlink: false })
      return [
        ...[...fs.dirs].filter(within).map((dir) => entry(dir, false)),
        ...[...fs.files.keys()].filter(within).map((file) => entry(file, true)),
      ]
    },
  }
})

import { copyFile } from '@tauri-apps/plugin-fs'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, type NewPage } from '@/features/storage'
import { importBundle, readBundle, writePageBundle } from './pageBundle'
import { createMeta, serializeMeta } from '@/features/pages/model/pageFile'

// Media files as the app names them.
const IMG = '00000000-0000-4000-8000-00000000000a.webp'
const GIF = '00000000-0000-4000-8000-00000000000b.gif'
const PDF = '00000000-0000-4000-8000-00000000000c.pdf'
const HTML = '00000000-0000-4000-8000-00000000000d.html'
const BANNER = '00000000-0000-4000-8000-00000000000e.png'

const BUNDLE = 'root/templates/plan'
const NOTE = '{"type":"doc","content":[]}'

let store: MemoryWorkspaceStore

beforeEach(() => {
  fs.files.clear()
  fs.dirs.clear()
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  store = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(store)
})

// The folder of the workspace's media/ that holds `name`.
function folderOf(name: string): string {
  const ext = name.slice(name.indexOf('.') + 1)
  return ext === 'pdf' ? 'pdf' : ext === 'html' ? 'html' : 'images'
}

// Files under `dir`, by their path in it, sorted.
function filesIn(dir: string): string[] {
  return [...fs.files.keys()].filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1)).sort()
}

// Puts `files` (path in the folder: text) into the folder `dir`.
function put(dir: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    const full = `${dir}/${path}`
    for (let folder = full.slice(0, full.lastIndexOf('/')); folder.includes('/'); folder = folder.slice(0, folder.lastIndexOf('/'))) fs.dirs.add(folder)
    fs.files.set(full, text)
  }
}

// A media file in the workspace's media/, registered with the store.
async function addMedia(name: string, text = name) {
  put('root/media', { [`${folderOf(name)}/${name}`]: text })
  const ext = name.slice(name.indexOf('.') + 1)
  await store.registerMedia({ uuid: name.slice(0, name.indexOf('.')), kind: ext === 'pdf' ? 'pdf' : ext === 'html' ? 'html' : 'image', ext })
}

function newPage(uuid: string, content: string, extra: Partial<NewPage> = {}): NewPage {
  return { uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content, contentVersion: 1, links: [], ...extra }
}

// A note body with these blocks, by their src.
const doc = (...srcs: string[]) => JSON.stringify({ type: 'doc', content: srcs.map((src) => ({ type: 'block', attrs: { src } })) })

describe('readBundle', () => {
  it('reads the meta, and the body only when asked', async () => {
    put(BUNDLE, { 'meta.json': serializeMeta({ ...createMeta('note'), title: 'Plan', icon: '📅' }), 'content.json': NOTE })
    const bundle = await readBundle(BUNDLE)
    expect(bundle.meta).toEqual({ ...createMeta('note'), title: 'Plan', icon: '📅' })
    expect(await bundle.loadContent()).toBe(NOTE)
  })

  it("refuses a folder that isn't a bundle", async () => {
    put('root/templates/damaged', { 'meta.json': '{ nope', 'content.json': NOTE })
    put('root/templates/no-content', { 'meta.json': serializeMeta(createMeta('note')) })
    put('root/templates/no-meta', { 'content.json': NOTE })
    // A banner must be named as a media file, not as banner.<ext> of the old folder format.
    put('root/templates/old-banner', { 'meta.json': serializeMeta({ ...createMeta('note'), banner: { file: 'banner.png', offsetY: 0 } }), 'content.json': NOTE, 'banner.png': 'png' })
    for (const name of ['damaged', 'no-content', 'no-meta', 'old-banner']) await expect(readBundle(`root/templates/${name}`), name).rejects.toThrow()
  })

  it('keeps a banner only when the bundle holds its image', async () => {
    const banner = { file: BANNER, offsetY: 30 }
    put('root/templates/a', { 'meta.json': serializeMeta({ ...createMeta('note'), banner }), 'content.json': NOTE, [`images/${BANNER}`]: 'png' })
    put('root/templates/b', { 'meta.json': serializeMeta({ ...createMeta('note'), banner }), 'content.json': NOTE })
    expect((await readBundle('root/templates/a')).meta.banner).toEqual(banner)
    expect((await readBundle('root/templates/b')).meta.banner).toBeUndefined()
  })

  it("refuses a body that is damaged or another type's", async () => {
    put('root/templates/a', { 'meta.json': serializeMeta(createMeta('note')), 'content.json': '{ nope' })
    put('root/templates/b', { 'meta.json': serializeMeta(createMeta('note')), 'content.json': '{"version":1,"items":[]}' })
    put('root/templates/c', { 'meta.json': serializeMeta(createMeta('whiteboard')), 'content.json': '{"version":1,"items":[]}' })
    await expect((await readBundle('root/templates/a')).loadContent()).rejects.toThrow()
    await expect((await readBundle('root/templates/b')).loadContent()).rejects.toThrow('not a note')
    expect(await (await readBundle('root/templates/c')).loadContent()).toBe('{"version":1,"items":[]}')
  })
})

describe('importBundle', () => {
  beforeEach(() => {
    put(BUNDLE, {
      'meta.json': '{}',
      'content.json': '{}',
      [`images/${IMG}`]: 'img',
      [`images/${GIF}`]: 'gif',
      'images/not-ours.webp': 'other',
      [`images/nested/${BANNER}`]: 'nested',
      [`pdf/${PDF}`]: 'pdf',
      [`html/${HTML}`]: 'html',
      [`boards/${IMG}`]: 'not in a media folder',
      [`media/images/${BANNER}`]: 'not at the bundle root',
      'boards/b1.json': '{"scene":1}',
      'boards/b2.json': '{"scene":2}',
    })
  })

  it('copies its media files in under their own names and registers them', async () => {
    await importBundle(BUNDLE, NOTE)
    expect(filesIn('root/media')).toEqual([`html/${HTML}`, `images/${IMG}`, `images/${GIF}`, `pdf/${PDF}`].sort())
    expect(fs.files.get(`root/media/images/${IMG}`)).toBe('img')

    // Registered: the store takes the images as banners, which it only does for images it knows.
    await store.createPage(newPage('page', NOTE))
    for (const file of [IMG, GIF]) await store.updatePageMeta('page', { banner: { file, offsetY: 0 } })
  })

  it('stores a file once, however often the bundle is used', async () => {
    await importBundle(BUNDLE, NOTE)
    fs.files.set(`${BUNDLE}/images/${IMG}`, 'changed')
    vi.mocked(copyFile).mockClear()
    await importBundle(BUNDLE, NOTE)
    expect(copyFile).not.toHaveBeenCalled()
    expect(fs.files.get(`root/media/images/${IMG}`)).toBe('img')
  })

  it('gives each board the body uses a new uuid, and points the body at it', async () => {
    const read = await importBundle(BUNDLE, doc('b1', IMG, 'b2'))
    const [first, second] = read.boards
    expect(read.boards.map((board) => board.scene)).toEqual(['{"scene":1}', '{"scene":2}'])
    expect([first.uuid, second.uuid]).not.toContain('b1')
    expect(JSON.parse(read.content)).toEqual(JSON.parse(doc(first.uuid, IMG, second.uuid)))

    const again = await importBundle(BUNDLE, doc('b1'))
    expect(again.boards[0].uuid, 'a second page from the same bundle').not.toBe(first.uuid)
  })

  it('leaves out boards without a file and refs that are no file name', async () => {
    fs.files.set('root/templates/x.json', '{}')
    const content = doc('missing', '../x')
    expect(await importBundle(BUNDLE, content)).toEqual({ content, boards: [] })
  })

  it('needs no folders but its own, and throws for a body that is not JSON', async () => {
    expect(await importBundle('root/templates/empty', NOTE)).toEqual({ content: NOTE, boards: [] })
    await expect(importBundle(BUNDLE, '{ nope')).rejects.toThrow()
  })
})

describe('writePageBundle', () => {
  const TO = 'root/templates/copy'

  it('writes the body, meta.json, its own boards and every media file it uses', async () => {
    for (const name of [IMG, GIF, PDF, HTML, BANNER]) await addMedia(name)
    const content = doc('own', 'foreign', IMG, PDF, HTML)
    await store.createPage(newPage('page', content, { title: 'Old', banner: { file: BANNER, offsetY: 40 } }))
    await store.createPage(newPage('other', NOTE))
    await store.saveBoard('page', 'own', { scene: JSON.stringify({ items: [{ type: 'image', src: GIF }] }), contentVersion: 1 })
    await store.saveBoard('other', 'foreign', { scene: '{"foreign":true}', contentVersion: 1 })

    const meta = await writePageBundle('page', { type: 'note', title: 'Plan', icon: '🗓️' }, TO)
    expect(meta).toEqual({ ...createMeta('note'), title: 'Plan', icon: '🗓️', banner: { file: BANNER, offsetY: 40 } })
    expect(filesIn(TO)).toEqual([
      'boards/own.json', 'content.json',
      `html/${HTML}`, `images/${IMG}`, `images/${GIF}`, `images/${BANNER}`, `pdf/${PDF}`,
      'meta.json',
    ].sort())
    expect(fs.files.get(`${TO}/content.json`)).toBe(content)
    expect(fs.files.get(`${TO}/meta.json`)).toBe(serializeMeta(meta))
    expect(fs.files.get(`${TO}/images/${BANNER}`)).toBe(BANNER)
  })

  it('leaves out a media file that is gone, and a banner whose image is gone', async () => {
    await store.registerMedia({ uuid: BANNER.slice(0, 36), kind: 'image', ext: 'png' })
    await store.createPage(newPage('page', doc(IMG), { banner: { file: BANNER, offsetY: 0 } }))
    const meta = await writePageBundle('page', { type: 'note', title: 'Plan' }, TO)
    expect(meta.banner).toBeUndefined()
    expect(filesIn(TO)).toEqual(['content.json', 'meta.json'])
  })

  it('throws for a page the store does not have', async () => {
    await expect(writePageBundle('gone', { type: 'note', title: 'Gone' }, TO)).rejects.toThrow()
  })
})

describe('a bundle written and used again', () => {
  it('makes pages with the same files, stored once, and boards of their own', async () => {
    // A page with an image in its body, one on its embedded board, and a banner.
    for (const name of [IMG, GIF, BANNER]) await addMedia(name)
    await store.createPage(newPage('page', doc('board', IMG), { banner: { file: BANNER, offsetY: 25 } }))
    await store.saveBoard('page', 'board', { scene: JSON.stringify({ items: [{ type: 'image', src: GIF }] }), contentVersion: 1 })
    await writePageBundle('page', { type: 'note', title: 'Plan' }, BUNDLE)

    // Another workspace, without any of the files.
    for (const path of [...fs.files.keys()]) if (path.startsWith('root/media/')) fs.files.delete(path)
    store = new MemoryWorkspaceStore()
    setActiveWorkspaceStore(store)

    const bundle = await readBundle(BUNDLE)
    const made: string[] = []
    for (const uuid of ['first', 'second']) {
      const { content, boards } = await importBundle(BUNDLE, await bundle.loadContent())
      const row = await store.createPage(newPage(uuid, content, { title: bundle.meta.title, banner: bundle.meta.banner, boards }))
      expect(row?.banner).toEqual({ file: BANNER, offsetY: 25 })
      expect(JSON.parse(content).content[1].attrs.src).toBe(IMG)
      made.push(boards[0].uuid)
      expect(await store.loadBoard(boards[0].uuid)).toMatchObject({ pageUuid: uuid, scene: JSON.stringify({ items: [{ type: 'image', src: GIF }] }) })
    }
    expect(made[0]).not.toBe(made[1])
    expect(filesIn('root/media')).toEqual([`images/${GIF}`, `images/${IMG}`, `images/${BANNER}`].sort())
  })
})
