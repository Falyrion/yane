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

import { writeTextFile, rename, mkdir, remove } from '@tauri-apps/plugin-fs'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, type NewPage } from '@/features/storage'
import { copyPageToFolder, createPageOnDisk, loadPage, readFavourites, readFolderBoards, readPageBanner, removePageFromDisk, savePageContent, writeFavourites, writePageMeta } from './persistence'
import { createMeta, serializeMeta } from './model/pageFile'
import type { PageType } from './model/types'
import type { TreePage } from './persistence'

const DIR = 'root/notes/page'
const META = `${DIR}/meta.json`

const options = {
  isValidContent: (parsed: unknown) => (parsed as { ok?: boolean })?.ok === true,
}

// The page as the tree has it: by default a note, titled as a new page is.
const NOTE: TreePage = { type: 'note', title: createMeta('note').title }

const load = (uuid = 'page', type: PageType = 'note', page: TreePage | null = NOTE) => loadPage(uuid, page, type, options)

let store: MemoryWorkspaceStore

// A page in the store, with `content` as its body.
function newPage(uuid: string, content = '{"ok":true}', extra: Partial<NewPage> = {}): NewPage {
  return { uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content, contentVersion: 1, links: [], media: [], ...extra }
}

// The page `page` in the store, and its folder with a meta.json unless that is null.
async function seed(content = '{"ok":true}', meta: string | null = serializeMeta(createMeta('note'))) {
  await store.createPage(newPage('page', content))
  fs.dirs.add(DIR)
  if (meta !== null) fs.files.set(META, meta)
}

const save = (content: string) => ({ content, contentVersion: 1, links: [], media: [] })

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

  it('takes the title and icon from the tree and the banner from meta.json', async () => {
    const banner = { file: 'banner.webp', offsetY: 30 }
    await seed(undefined, serializeMeta({ ...createMeta('note'), title: 'Old', icon: '📄', banner }))

    expect(await load('page', 'note', { type: 'note', title: 'New', icon: '🌱' })).toMatchObject({
      status: 'ok', meta: { type: 'note', title: 'New', icon: '🌱', banner },
    })
    const result = await load('page', 'note', { type: 'note', title: 'New' })
    expect(result.status === 'ok' && result.meta.icon, 'the icon was removed').toBeUndefined()
  })

  it('opens without a banner when meta.json is missing or damaged', async () => {
    await seed(undefined, null)
    expect(await load()).toEqual({ status: 'ok', meta: createMeta('note'), content: '{"ok":true}' })
    fs.files.set(META, '{ nope')
    expect(await load()).toEqual({ status: 'ok', meta: createMeta('note'), content: '{"ok":true}' })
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

  it('works the same without a filesystem, with the banner kept in memory', async () => {
    tauri = false
    await store.createPage(newPage('page'))
    const banner = { file: 'banner.png', offsetY: 20 }
    await writePageMeta('page', { ...createMeta('note'), banner })
    expect(await load()).toEqual({ status: 'ok', meta: { ...createMeta('note'), banner }, content: '{"ok":true}' })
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

describe('readPageBanner', () => {
  it("reads the banner meta.json names, and null for none or a file it can't read", async () => {
    const banner = { file: 'banner.png', offsetY: 10 }
    await seed(undefined, serializeMeta({ ...createMeta('note'), banner }))
    expect(await readPageBanner('page')).toEqual(banner)

    fs.files.set(META, serializeMeta(createMeta('note')))
    expect(await readPageBanner('page')).toBeNull()
    fs.files.set(META, '{ nope')
    expect(await readPageBanner('page')).toBeNull()
    expect(await readPageBanner('gone')).toBeNull()
  })
})

describe('createPageOnDisk', () => {
  it('writes the folder with its meta.json', async () => {
    await createPageOnDisk('page', createMeta('note'))
    expect(fs.dirs.has(DIR)).toBe(true)
    expect(fs.files.get(META)).toBe(serializeMeta(createMeta('note')))
    expect(rename).toHaveBeenCalledWith(`${META}.tmp`, META)
  })

  describe("with another folder's files", () => {
    const FROM = 'root/templates/plan'
    const meta = { ...createMeta('note'), banner: { file: 'banner.webp', offsetY: 50 } }

    beforeEach(() => {
      for (const dir of ['', '/images', '/images/nested', '/boards', '/other']) fs.dirs.add(FROM + dir)
      for (const file of ['banner.webp', 'view.json', 'Plan.md', 'content.json', 'images/a.webp', 'images/b.gif', 'boards/c.json', 'other/d.txt']) {
        fs.files.set(`${FROM}/${file}`, file)
      }
    })

    it('copies the banner and the asset folders, and nothing else', async () => {
      await createPageOnDisk('page', meta, FROM)
      const copied = [...fs.files.keys()].filter((path) => path.startsWith(`${DIR}/`)).map((path) => path.slice(DIR.length + 1))
      expect(copied.sort()).toEqual(['banner.webp', 'images/a.webp', 'images/b.gif', 'meta.json'])
    })

    it('writes no meta.json when a file could not be copied', async () => {
      fs.files.delete(`${FROM}/banner.webp`)
      await expect(createPageOnDisk('page', meta, FROM)).rejects.toThrow()
      expect(fs.files.has(META)).toBe(false)
    })
  })

  it('keeps only the banner without a filesystem', async () => {
    tauri = false
    const banner = { file: 'banner.png', offsetY: 0 }
    await createPageOnDisk('page', { ...createMeta('note'), banner })
    expect(await readPageBanner('page')).toEqual(banner)
    expect(mkdir).not.toHaveBeenCalled()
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

  it("writes the body, meta.json, the page's files and its own boards", async () => {
    const banner = { file: 'banner.webp', offsetY: 40 }
    const content = JSON.stringify({ ok: true, content: [{ attrs: { src: 'own' } }, { attrs: { src: 'foreign' } }, { attrs: { src: 'new' } }] })
    await seed(content, serializeMeta({ ...createMeta('note'), title: 'Old', banner }))
    fs.files.set(`${DIR}/banner.webp`, 'banner')
    fs.dirs.add(`${DIR}/images`)
    fs.files.set(`${DIR}/images/a.webp`, 'a')
    await store.createPage(newPage('other'))
    await store.saveBoard('page', 'own', { scene: '{"own":true}', contentVersion: 1 })
    await store.saveBoard('other', 'foreign', { scene: '{"foreign":true}', contentVersion: 1 })

    const meta = await copyPageToFolder('page', { type: 'note', title: 'Plan', icon: '🗓️' }, TO)
    expect(meta).toEqual({ ...createMeta('note'), title: 'Plan', icon: '🗓️', banner })
    expect(fs.files.get(`${TO}/content.json`)).toBe(content)
    expect(fs.files.get(`${TO}/meta.json`)).toBe(serializeMeta(meta))
    expect(fs.files.get(`${TO}/banner.webp`)).toBe('banner')
    expect(fs.files.get(`${TO}/images/a.webp`)).toBe('a')
    expect(fs.files.get(`${TO}/boards/own.json`)).toBe('{"own":true}')
    expect(fs.files.has(`${TO}/boards/foreign.json`), "another page's board").toBe(false)
  })

  it('throws for a page the store does not have', async () => {
    await expect(copyPageToFolder('gone', NOTE, TO)).rejects.toThrow()
  })
})

describe('meta.json writes', () => {
  it('stage to a temp file and rename it into place', async () => {
    await seed()
    const meta = { ...createMeta('note'), title: 'v2' }
    await writePageMeta('page', meta)
    expect(writeTextFile).toHaveBeenCalledWith(`${META}.tmp`, serializeMeta(meta))
    expect(rename).toHaveBeenCalledWith(`${META}.tmp`, META)
    expect(fs.files.get(META)).toBe(serializeMeta(meta))
    expect(fs.files.has(`${META}.tmp`)).toBe(false)
  })

  it('keep the old file when staging fails', async () => {
    await seed()
    vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('disk full'))
    await expect(writePageMeta('page', { ...createMeta('note'), title: 'v2' })).rejects.toThrow('disk full')
    expect(fs.files.get(META)).toBe(serializeMeta(createMeta('note')))
  })

  it('to the same path run one at a time and the last one wins', async () => {
    await seed()
    await Promise.all(['v1', 'v2', 'v3'].map((title) => writePageMeta('page', { ...createMeta('note'), title })))
    expect(fs.files.get(META)).toBe(serializeMeta({ ...createMeta('note'), title: 'v3' }))
    expect(fs.files.has(`${META}.tmp`)).toBe(false)
  })

  it('carry on after an earlier write failed', async () => {
    await seed()
    vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('disk full'))
    const failed = writePageMeta('page', { ...createMeta('note'), title: 'v1' })
    const next = writePageMeta('page', { ...createMeta('note'), title: 'v2' })
    await expect(failed).rejects.toThrow('disk full')
    await next
    expect(fs.files.get(META)).toBe(serializeMeta({ ...createMeta('note'), title: 'v2' }))
  })

  it("don't create a page's folder", async () => {
    await expect(writePageMeta('page', createMeta('note'))).rejects.toThrow('no such directory')
    expect(mkdir).not.toHaveBeenCalled()
    expect(fs.dirs.has(DIR)).toBe(false)
  })
})

describe('favourites.json', () => {
  const FAVOURITES = 'root/.yane/favourites.json'

  beforeEach(() => fs.dirs.add('root/.yane'))

  it('reads back what was written, and is written atomically', async () => {
    await writeFavourites(['b', 'a'])
    expect(await readFavourites()).toEqual(['b', 'a'])
    expect(rename).toHaveBeenCalledWith(`${FAVOURITES}.tmp`, FAVOURITES)
  })

  it('reads as null when missing or damaged, and can be written over', async () => {
    expect(await readFavourites()).toBeNull()

    fs.files.set(FAVOURITES, '{ nope')
    expect(await readFavourites()).toBeNull()

    await writeFavourites(['a'])
    expect(await readFavourites()).toEqual(['a'])
  })

  it('does nothing without a filesystem', async () => {
    tauri = false
    expect(await writeFavourites(['a'])).toBe(false)
    expect(await readFavourites()).toBeNull()
    expect(writeTextFile).not.toHaveBeenCalled()
  })
})

describe('removePageFromDisk', () => {
  it('deletes the folder and blocks later writes', async () => {
    fs.dirs.add('root/notes/deleted-1')
    fs.files.set('root/notes/deleted-1/meta.json', '{}')

    await removePageFromDisk('deleted-1')
    expect(fs.dirs.has('root/notes/deleted-1')).toBe(false)

    expect(await writePageMeta('deleted-1', createMeta('note'))).toBe(false)
    expect(fs.dirs.has('root/notes/deleted-1')).toBe(false)
    expect(fs.files.size).toBe(0)
  })

  it('blocks writes from the moment it is called', async () => {
    fs.dirs.add('root/notes/deleted-2')
    const removing = removePageFromDisk('deleted-2')
    expect(await writePageMeta('deleted-2', createMeta('note'))).toBe(false)
    await removing
    expect(fs.files.size).toBe(0)
  })

  it('waits for a running write so nothing is left behind', async () => {
    const path = 'root/notes/deleted-3/meta.json'
    fs.dirs.add('root/notes/deleted-3')

    // Hold the write open until the delete has had every chance to run.
    let finishWrite!: () => void
    vi.mocked(writeTextFile).mockImplementationOnce(async (file, text) => {
      await new Promise<void>((resolve) => { finishWrite = resolve })
      fs.files.set(file as string, text as string)
    })

    const writing = writePageMeta('deleted-3', createMeta('note'))
    await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalled())

    const removing = removePageFromDisk('deleted-3')
    await new Promise((resolve) => setTimeout(resolve))
    expect(remove).not.toHaveBeenCalled()

    finishWrite()
    await Promise.all([writing, removing])

    expect(remove).toHaveBeenCalledOnce()
    expect(fs.dirs.has('root/notes/deleted-3')).toBe(false)
    expect(fs.files.has(path)).toBe(false)
    expect(fs.files.has(`${path}.tmp`)).toBe(false)
  })
})
