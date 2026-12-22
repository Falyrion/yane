import { beforeEach, describe, expect, it, vi } from 'vitest'

// An in-memory filesystem standing in for plugin-fs. A path listed in `locked`
// exists but can't be read.
const fs = vi.hoisted(() => ({
  files: new Map<string, string>(),
  dirs: new Set<string>(),
  locked: new Set<string>(),
}))

let tauri = true

vi.mock('@/shared/platform', () => ({ isTauri: () => tauri }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root', WORKSPACE_DIRNAME: '.yane' }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@/shared/reveal', () => ({ revealInExplorer: vi.fn() }))
// Reached through the media feature. Its index holds components this test can't load.
vi.mock('@/features/settings', () => ({ currentSettings: () => ({ optimizeImages: false }) }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: async (path: string) => {
    if (fs.locked.has(path)) throw new Error('locked')
    const text = fs.files.get(path)
    if (text === undefined) throw new Error('not found')
    return text
  },
  writeTextFile: vi.fn(async (path: string, text: string) => {
    const dir = path.slice(0, path.lastIndexOf('/'))
    if (!fs.dirs.has(dir)) throw new Error('no such directory')
    fs.files.set(path, text)
  }),
  rename: vi.fn(async (from: string, to: string) => {
    fs.files.set(to, fs.files.get(from)!)
    fs.files.delete(from)
  }),
  exists: async (path: string) => fs.files.has(path) || fs.locked.has(path) || fs.dirs.has(path),
  mkdir: vi.fn(async (path: string) => { fs.dirs.add(path) }),
  copyFile: vi.fn(async (from: string, to: string) => {
    const text = fs.files.get(from)
    if (text === undefined) throw new Error('not found')
    if (!fs.dirs.has(to.slice(0, to.lastIndexOf('/')))) throw new Error('no such directory')
    fs.files.set(to, text)
  }),
  readDir: async (path: string) => {
    if (!fs.dirs.has(path)) throw new Error('not found')
    const within = (entry: string) => entry.startsWith(`${path}/`) && !entry.slice(path.length + 1).includes('/')
    const entry = (full: string, isFile: boolean) => ({ name: full.slice(path.length + 1), isFile, isDirectory: !isFile, isSymlink: false })
    return [
      ...[...fs.dirs].filter(within).map((dir) => entry(dir, false)),
      ...[...fs.files.keys()].filter(within).map((file) => entry(file, true)),
    ]
  },
  remove: vi.fn(async (path: string) => {
    fs.dirs.delete(path)
    for (const file of [...fs.files.keys()]) {
      if (file.startsWith(`${path}/`)) fs.files.delete(file)
    }
  }),
}))

import { writeTextFile, rename, remove } from '@tauri-apps/plugin-fs'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, type NewPage } from '@/features/storage'
import { revealInExplorer } from '@/shared/reveal'
import { copyPageToFolder, importFolderFiles, loadPage, readFolderBoards, readPageView, removePageFromDisk, savePageContent, savePageExport, writePageView } from './persistence'
import { createMeta, serializeMeta } from './model/pageFile'
import type { PageType } from './model/types'
import type { TreePage } from './persistence'

const DIR = 'root/notes/page'

// Media files as the app names them.
const IMG = '00000000-0000-4000-8000-00000000000a.webp'
const GIF = '00000000-0000-4000-8000-00000000000b.gif'
const PDF = '00000000-0000-4000-8000-00000000000c.pdf'
const HTML = '00000000-0000-4000-8000-00000000000d.html'
const uuidOf = (name: string) => name.slice(0, name.indexOf('.'))

const options = {
  isValidContent: (parsed: unknown) => (parsed as { ok?: boolean })?.ok === true,
}

// The page as the tree has it: by default a note, titled as a new page is.
const NOTE: TreePage = { type: 'note', title: createMeta('note').title }

const load = (uuid = 'page', type: PageType = 'note', page: TreePage | null = NOTE) => loadPage(uuid, page, type, options)

let store: MemoryWorkspaceStore

// A page in the store, with `content` as its body.
function newPage(uuid: string, content = '{"ok":true}', extra: Partial<NewPage> = {}): NewPage {
  return { uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content, contentVersion: 1, links: [], ...extra }
}

// The page `page` in the store, with `content` as its body.
async function seed(content = '{"ok":true}', extra: Partial<NewPage> = {}) {
  await store.createPage(newPage('page', content, extra))
}

// A media file in media/, registered with the store.
async function addMedia(name: string, text = name) {
  const ext = name.slice(name.indexOf('.') + 1)
  const kind = ext === 'pdf' ? 'pdf' : ext === 'html' ? 'html' : 'image'
  const folder = `root/media/${kind === 'image' ? 'images' : kind}`
  fs.dirs.add(folder)
  fs.files.set(`${folder}/${name}`, text)
  await store.registerMedia({ uuid: uuidOf(name), kind, ext })
}

const save = (content: string) => ({ content, contentVersion: 1, links: [] })

beforeEach(() => {
  tauri = true
  fs.files.clear()
  fs.dirs.clear()
  fs.locked.clear()
  vi.clearAllMocks()
  store = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(store)
})

describe('loadPage', () => {
  it('loads a valid page', async () => {
    await seed()
    expect(await load()).toEqual({ status: 'ok', meta: createMeta('note'), content: '{"ok":true}' })
  })

  it('reports a page the store does not have as missing', async () => {
    expect(await load()).toEqual({ status: 'missing' })
  })

  it('reports a page the tree does not have as missing, whatever the store has', async () => {
    await seed()
    expect(await load('page', 'note', null)).toEqual({ status: 'missing' })
  })

  it('refuses a page the tree or the store says is of another type', async () => {
    await seed()
    expect(await load('page', 'note', { type: 'whiteboard', title: 'Board' })).toEqual({ status: 'wrong-type' })
    expect(await load('page', 'whiteboard', { type: 'whiteboard', title: 'Board' })).toEqual({ status: 'wrong-type' })
  })

  it('reports a damaged body as corrupt', async () => {
    await seed('{"ok":')
    expect(await load()).toEqual({ status: 'corrupt' })
  })

  it("reports a body failing the editor's check as corrupt", async () => {
    await seed('{"ok":false}')
    expect(await load()).toEqual({ status: 'corrupt' })
  })

  it('reports a store that fails as unreadable', async () => {
    await seed()
    vi.spyOn(store, 'loadPage').mockRejectedValueOnce(new Error('disk I/O error'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    expect(await load()).toEqual({ status: 'unreadable' })
  })

  it('takes the title and icon from the tree and the banner from the store', async () => {
    const banner = { file: IMG, offsetY: 30 }
    await addMedia(IMG)
    await seed(undefined, { title: 'Old', icon: '📄', banner })

    expect(await load('page', 'note', { type: 'note', title: 'New', icon: '🌱' })).toMatchObject({
      status: 'ok', meta: { type: 'note', title: 'New', icon: '🌱', banner },
    })
    const result = await load('page', 'note', { type: 'note', title: 'New' })
    expect(result.status === 'ok' && result.meta.icon, 'the icon was removed').toBeUndefined()
  })

  it('waits for a running save, so reopening a page reads what was just saved', async () => {
    await seed()

    let finishSave!: () => void
    const original = store.savePageContent.bind(store)
    vi.spyOn(store, 'savePageContent').mockImplementationOnce(async (uuid, next) => {
      await new Promise<void>((resolve) => { finishSave = resolve })
      return original(uuid, next)
    })

    const saving = savePageContent('page', save('{"ok":true,"v":2}'))
    await vi.waitFor(() => expect(store.savePageContent).toHaveBeenCalled())

    const loading = load()
    await new Promise((resolve) => setTimeout(resolve))
    finishSave()
    await saving

    expect(await loading).toMatchObject({ status: 'ok', content: '{"ok":true,"v":2}' })
  })

  it('works the same without a filesystem', async () => {
    tauri = false
    await addMedia(IMG)
    await seed(undefined, { banner: { file: IMG, offsetY: 20 } })
    expect(await load()).toEqual({ status: 'ok', meta: { ...createMeta('note'), banner: { file: IMG, offsetY: 20 } }, content: '{"ok":true}' })
    expect(writeTextFile).not.toHaveBeenCalled()
  })
})

describe('savePageContent', () => {
  it('saves to the store, one save of a page after the other', async () => {
    await seed()
    const order: string[] = []
    const original = store.savePageContent.bind(store)
    vi.spyOn(store, 'savePageContent').mockImplementation(async (uuid, next) => {
      // The first save takes longer, and must still land first.
      await new Promise((resolve) => setTimeout(resolve, next.content.includes('1') ? 20 : 0))
      order.push(next.content)
      return original(uuid, next)
    })

    await Promise.all([savePageContent('page', save('{"ok":true,"v":1}')), savePageContent('page', save('{"ok":true,"v":2}'))])
    expect(order).toEqual(['{"ok":true,"v":1}', '{"ok":true,"v":2}'])
    expect(await store.loadPage('page')).toMatchObject({ content: '{"ok":true,"v":2}' })
  })

  it('goes to the workspace open when it was made, even after a switch', async () => {
    await seed()
    const saving = savePageContent('page', save('{"ok":true,"v":2}'))
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    expect(await saving).toBe(true)
    expect(await store.loadPage('page')).toMatchObject({ content: '{"ok":true,"v":2}' })
  })

  it('reports false for a page that is gone', async () => {
    expect(await savePageContent('gone', save('{}'))).toBe(false)
  })
})

describe('importFolderFiles', () => {
  const FROM = 'root/templates/plan'
  const meta = { ...createMeta('note'), banner: { file: 'banner.webp', offsetY: 50 } }

  beforeEach(() => {
    for (const dir of ['', '/images', '/images/nested', '/pdf', '/html', '/boards', '/other']) fs.dirs.add(FROM + dir)
    for (const file of ['banner.webp', 'meta.json', 'content.json', `images/${IMG}`, `images/${GIF}`, 'images/a.webp', `images/nested/${IMG}`, `pdf/${PDF}`, `html/${HTML}`, 'boards/c.json', `other/${IMG}`]) {
      fs.files.set(`${FROM}/${file}`, file)
    }
  })

  const media = () => [...fs.files.keys()].filter((path) => path.startsWith('root/media/')).map((path) => path.slice('root/media/'.length)).sort()

  it('copies the media files under their own names and the banner as a new image', async () => {
    const imported = await importFolderFiles(FROM, meta)

    const banner = imported.banner!.file
    expect(banner).toMatch(/^[0-9a-f-]{36}\.webp$/)
    expect(imported).toEqual({ ...meta, banner: { file: banner, offsetY: 50 } })
    expect(media()).toEqual([`html/${HTML}`, `images/${IMG}`, `images/${GIF}`, `images/${banner}`, `pdf/${PDF}`].sort())
    expect(fs.files.get(`root/media/images/${banner}`)).toBe('banner.webp')

    // All registered: the store takes them as banners, which it only does for images it knows.
    await seed()
    for (const file of [IMG, GIF, banner]) await store.updatePageMeta('page', { banner: { file, offsetY: 0 } })
  })

  it('stores a file once, however often the template is used', async () => {
    await importFolderFiles(FROM, meta)
    fs.files.set(`${FROM}/images/${IMG}`, 'changed')
    await importFolderFiles(FROM, meta)
    expect(fs.files.get(`root/media/images/${IMG}`)).toBe(`images/${IMG}`)
    expect(media().filter((name) => name.startsWith('images/'))).toHaveLength(4) // two banners
  })

  it('throws when the banner is missing', async () => {
    fs.files.delete(`${FROM}/banner.webp`)
    await expect(importFolderFiles(FROM, meta)).rejects.toThrow()
  })

  it('needs no folders but its own', async () => {
    expect(await importFolderFiles('root/templates/empty', createMeta('note'))).toEqual(createMeta('note'))
    expect(media()).toEqual([])
  })
})

describe('readFolderBoards', () => {
  const FROM = 'root/templates/plan'
  const doc = (...srcs: string[]) => JSON.stringify({ type: 'doc', content: srcs.map((src) => ({ type: 'whiteboardBlock', attrs: { src } })) })

  beforeEach(() => {
    fs.dirs.add(`${FROM}/boards`)
    fs.files.set(`${FROM}/boards/b1.json`, '{"scene":1}')
    fs.files.set(`${FROM}/boards/b2.json`, '{"scene":2}')
  })

  it('gives each board the content uses a new uuid, and points the content at it', async () => {
    const read = await readFolderBoards(FROM, doc('b1', 'image.webp', 'b2'))
    const [first, second] = read.boards
    expect(read.boards.map((board) => board.scene)).toEqual(['{"scene":1}', '{"scene":2}'])
    expect([first.uuid, second.uuid]).not.toContain('b1')
    expect(JSON.parse(read.content)).toEqual(JSON.parse(doc(first.uuid, 'image.webp', second.uuid)))

    const again = await readFolderBoards(FROM, doc('b1'))
    expect(again.boards[0].uuid, 'a second page from the same template').not.toBe(first.uuid)
  })

  it('leaves out boards without a file and refs that are no file name', async () => {
    fs.files.set('root/templates/x.json', '{}')
    const content = doc('missing', '../x')
    expect(await readFolderBoards(FROM, content)).toEqual({ content, boards: [] })
  })
})

describe('copyPageToFolder', () => {
  const TO = 'root/templates/copy'

  it("writes the body, meta.json, the media it uses, the banner and its own boards", async () => {
    const BANNER = '00000000-0000-4000-8000-0000000000ee.png'
    for (const name of [IMG, GIF, PDF, HTML, BANNER]) await addMedia(name)
    const content = JSON.stringify({ ok: true, content: [
      { attrs: { src: 'own' } }, { attrs: { src: 'foreign' } }, { attrs: { src: IMG } }, { attrs: { src: PDF } }, { attrs: { src: HTML } },
    ] })
    await seed(content, { title: 'Old', banner: { file: BANNER, offsetY: 40 } })
    await store.createPage(newPage('other'))
    await store.saveBoard('page', 'own', { scene: JSON.stringify({ items: [{ type: 'image', src: GIF }] }), contentVersion: 1 })
    await store.saveBoard('other', 'foreign', { scene: '{"foreign":true}', contentVersion: 1 })

    const meta = await copyPageToFolder('page', { type: 'note', title: 'Plan', icon: '🗓️' }, TO)
    expect(meta).toEqual({ ...createMeta('note'), title: 'Plan', icon: '🗓️', banner: { file: 'banner.png', offsetY: 40 } })
    expect(fs.files.get(`${TO}/content.json`)).toBe(content)
    expect(fs.files.get(`${TO}/meta.json`)).toBe(serializeMeta(meta))
    expect(fs.files.get(`${TO}/banner.png`)).toBe(BANNER)
    const copied = [...fs.files.keys()].filter((path) => /\/(images|pdf|html)\//.test(path) && path.startsWith(TO)).map((path) => path.slice(TO.length + 1))
    expect(copied.sort()).toEqual([`html/${HTML}`, `images/${IMG}`, `images/${GIF}`, `pdf/${PDF}`].sort())
    expect(fs.files.get(`${TO}/boards/own.json`)).toContain(GIF)
    expect(fs.files.has(`${TO}/boards/foreign.json`), "another page's board").toBe(false)
  })

  it('leaves out a media file that is gone', async () => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
    await seed(JSON.stringify({ ok: true, src: IMG }))
    await copyPageToFolder('page', NOTE, TO)
    expect(fs.files.has(`${TO}/images/${IMG}`)).toBe(false)
    expect(fs.files.has(`${TO}/meta.json`)).toBe(true)
  })

  it('throws for a page the store does not have', async () => {
    await expect(copyPageToFolder('gone', NOTE, TO)).rejects.toThrow()
  })
})

describe('savePageExport', () => {
  const MD = `${DIR}/Plan.md`
  const markdown = `# Plan\n\n![](./images/${IMG})\n[Spec](./pdf/${PDF})\n![](./images/${GIF})\n![](./images/not-ours.png)\n`

  it('writes the file into the page folder, with the media it links to, and reveals it', async () => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
    await addMedia(IMG)
    await addMedia(PDF)

    expect(await savePageExport('page', 'Plan.md', markdown)).toBe(true)
    expect(writeTextFile).toHaveBeenCalledWith(`${MD}.tmp`, markdown)
    expect(rename).toHaveBeenCalledWith(`${MD}.tmp`, MD)
    expect(fs.files.get(MD)).toBe(markdown)
    expect(fs.files.get(`${DIR}/images/${IMG}`)).toBe(IMG)
    expect(fs.files.get(`${DIR}/pdf/${PDF}`)).toBe(PDF)
    expect(fs.files.has(`${DIR}/images/${GIF}`), 'a file that is gone is left out').toBe(false)
    expect(revealInExplorer).toHaveBeenCalledWith(MD)
  })

  it('replaces an earlier export, one write after the other', async () => {
    await Promise.all(['v1', 'v2', 'v3'].map((text) => savePageExport('page', 'Plan.md', text)))
    expect(fs.files.get(MD)).toBe('v3')
    expect(fs.files.has(`${MD}.tmp`)).toBe(false)
  })

  it('keeps the old file when staging fails', async () => {
    await savePageExport('page', 'Plan.md', 'v1')
    vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('disk full'))
    await expect(savePageExport('page', 'Plan.md', 'v2')).rejects.toThrow('disk full')
    expect(fs.files.get(MD)).toBe('v1')
  })

  it('does nothing without a filesystem', async () => {
    tauri = false
    expect(await savePageExport('page', 'Plan.md', markdown)).toBe(false)
    expect(fs.files.size).toBe(0)
  })
})

describe('page views', () => {
  it('reads back a view saved just before, without waiting for the save', async () => {
    await store.createPage(newPage('page'))
    writePageView('page', { x: 1, y: 2, zoom: 1.5 })
    expect(await readPageView('page')).toEqual({ x: 1, y: 2, zoom: 1.5 })
  })

  it('reads as null when none was saved, the page is gone, or the store fails', async () => {
    expect(await readPageView('page')).toBeNull()
    writePageView('gone', { x: 1 })
    expect(await readPageView('gone')).toBeNull()

    await store.createPage(newPage('page'))
    vi.spyOn(store, 'loadPageView').mockRejectedValueOnce(new Error('locked'))
    expect(await readPageView('page')).toBeNull()
  })
})

describe('removePageFromDisk', () => {
  it('deletes the folder and blocks later exports', async () => {
    fs.dirs.add('root/notes/deleted-1')
    fs.files.set('root/notes/deleted-1/Plan.md', '# Plan')

    await removePageFromDisk('deleted-1')
    expect(fs.dirs.has('root/notes/deleted-1')).toBe(false)
    expect(fs.files.size).toBe(0)

    expect(await savePageExport('deleted-1', 'Plan.md', '# Plan')).toBe(false)
    expect(fs.dirs.has('root/notes/deleted-1')).toBe(false)
    expect(fs.files.size).toBe(0)
  })

  it('is fine with a page that never had a folder', async () => {
    expect(await removePageFromDisk('deleted-2')).toBe(true)
    expect(remove).toHaveBeenCalledWith('root/notes/deleted-2', { recursive: true })
  })
})
