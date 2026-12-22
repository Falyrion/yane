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
import { createPageOnDisk, isPageRemoved, loadPage, readFavourites, readPageBanner, readGraph, removePageFromDisk, writeFavourites, writeGraph, writePageContent, writePageMeta } from './persistence'
import { createMeta, serializeMeta } from './model/pageFile'
import type { PageType } from './model/types'
import type { TreePage } from './persistence'

const DIR = 'root/notes/page'
const META = `${DIR}/meta.json`
const CONTENT = `${DIR}/content.json`

const options = {
  emptyContent: '{"empty":true}',
  isValidContent: (parsed: unknown) => (parsed as { ok?: boolean })?.ok === true,
}

// The page as the tree has it: by default a note, titled as a new page is.
const NOTE: TreePage = { type: 'note', title: createMeta('note').title }

const load = (uuid = 'page', type: PageType = 'note', page: TreePage | null = NOTE) => loadPage(uuid, page, type, options)

// Each test gets its own uuid where it deletes a page, as deletions last the session.
function seed(meta: string | null = serializeMeta(createMeta('note')), content: string | null = '{"ok":true}') {
  fs.dirs.add(DIR)
  if (meta !== null) fs.files.set(META, meta)
  if (content !== null) fs.files.set(CONTENT, content)
}

beforeEach(() => {
  tauri = true
  fs.files.clear()
  fs.dirs.clear()
  fs.locked.clear()
  vi.clearAllMocks()
})

describe('loadPage', () => {
  it('loads a valid page', async () => {
    seed()
    expect(await load()).toEqual({ status: 'ok', meta: createMeta('note'), content: '{"ok":true}' })
  })

  it('reports a missing meta.json as missing', async () => {
    seed(null)
    expect(await load()).toEqual({ status: 'missing' })
  })

  it('reports a missing content.json as missing', async () => {
    seed(undefined, null)
    expect(await load()).toEqual({ status: 'missing' })
  })

  it('reports a damaged meta.json as corrupt', async () => {
    seed('{ nope')
    expect(await load()).toEqual({ status: 'corrupt' })
  })

  it('reports a damaged content.json as corrupt', async () => {
    seed(undefined, '{"ok":')
    expect(await load()).toEqual({ status: 'corrupt' })
  })

  it("reports content failing the editor's check as corrupt", async () => {
    seed(undefined, '{"ok":false}')
    expect(await load()).toEqual({ status: 'corrupt' })
  })

  it('reports a page the tree does not have as missing, whatever is on disk', async () => {
    seed()
    expect(await load('page', 'note', null)).toEqual({ status: 'missing' })
  })

  it('refuses a page the tree says is of another type', async () => {
    seed()
    expect(await load('page', 'note', { type: 'whiteboard', title: 'Board' })).toEqual({ status: 'wrong-type' })
  })

  it('refuses a meta.json of another type', async () => {
    seed(serializeMeta(createMeta('whiteboard')))
    expect(await load()).toEqual({ status: 'wrong-type' })
  })

  it('takes the title and icon from the tree and the banner from meta.json', async () => {
    const banner = { file: 'banner.webp', offsetY: 30 }
    seed(serializeMeta({ ...createMeta('note'), title: 'Old', icon: '📄', banner }))

    expect(await load('page', 'note', { type: 'note', title: 'New', icon: '🌱' })).toMatchObject({
      status: 'ok', meta: { type: 'note', title: 'New', icon: '🌱', banner },
    })
    const result = await load('page', 'note', { type: 'note', title: 'New' })
    expect(result.status === 'ok' && result.meta.icon, 'the icon was removed').toBeUndefined()
  })

  it('reports a locked file as unreadable', async () => {
    seed()
    fs.locked.add(CONTENT)
    expect(await load()).toEqual({ status: 'unreadable' })
  })

  it('waits for a running save, so reopening a page reads what was just saved', async () => {
    seed()

    let finishWrite!: () => void
    vi.mocked(writeTextFile).mockImplementationOnce(async (file, text) => {
      await new Promise<void>((resolve) => { finishWrite = resolve })
      fs.files.set(file as string, text as string)
    })

    const writing = writePageContent('page', '{"ok":true,"v":2}')
    await vi.waitFor(() => expect(writeTextFile).toHaveBeenCalled())

    const loading = load()
    await new Promise((resolve) => setTimeout(resolve))
    finishWrite()
    await writing

    expect(await loading).toMatchObject({ status: 'ok', content: '{"ok":true,"v":2}' })
  })

  it('opens a fresh page when there is no filesystem', async () => {
    tauri = false
    expect(await load()).toEqual({ status: 'ok', meta: createMeta('note'), content: options.emptyContent })
  })
})

describe('readPageBanner', () => {
  it("reads the banner meta.json names, and null for none or a file it can't read", async () => {
    const banner = { file: 'banner.png', offsetY: 10 }
    seed(serializeMeta({ ...createMeta('note'), banner }))
    expect(await readPageBanner('page')).toEqual(banner)

    seed()
    expect(await readPageBanner('page')).toBeNull()
    seed('{ nope')
    expect(await readPageBanner('page')).toBeNull()
    expect(await readPageBanner('gone')).toBeNull()
  })
})

describe('createPageOnDisk', () => {
  it('writes both files so the page loads', async () => {
    await createPageOnDisk('page', createMeta('note'), '{"ok":true}')
    expect(await load()).toEqual({ status: 'ok', meta: createMeta('note'), content: '{"ok":true}' })
  })

  it('writes meta.json last', async () => {
    await createPageOnDisk('page', createMeta('note'), '{"ok":true}')
    const renamed = vi.mocked(rename).mock.calls.map(([, to]) => to)
    expect(renamed).toEqual([CONTENT, META])
  })

  describe("with another folder's files", () => {
    const FROM = 'root/templates/plan'
    const meta = { ...createMeta('note'), banner: { file: 'banner.webp', offsetY: 50 } }

    beforeEach(() => {
      for (const dir of ['', '/images', '/images/nested', '/boards', '/other']) fs.dirs.add(FROM + dir)
      for (const file of ['banner.webp', 'view.json', 'Plan.md', 'images/a.webp', 'images/b.gif', 'boards/c.json', 'other/d.txt']) {
        fs.files.set(`${FROM}/${file}`, file)
      }
    })

    it('copies the banner and the asset folders, and nothing else', async () => {
      await createPageOnDisk('page', meta, '{"ok":true}', FROM)
      const copied = [...fs.files.keys()].filter((path) => path.startsWith(`${DIR}/`)).map((path) => path.slice(DIR.length + 1))
      expect(copied.sort()).toEqual(['banner.webp', 'boards/c.json', 'content.json', 'images/a.webp', 'images/b.gif', 'meta.json'])
      expect(await load()).toEqual({ status: 'ok', meta, content: '{"ok":true}' })
    })

    it('writes no meta.json when a file could not be copied', async () => {
      fs.files.delete(`${FROM}/banner.webp`)
      await expect(createPageOnDisk('page', meta, '{"ok":true}', FROM)).rejects.toThrow()
      expect(fs.files.has(META)).toBe(false)
    })
  })
})

describe('writes', () => {
  it('stage to a temp file and rename it into place', async () => {
    seed()
    await writePageContent('page', '{"ok":true,"v":2}')
    expect(writeTextFile).toHaveBeenCalledWith(`${CONTENT}.tmp`, '{"ok":true,"v":2}')
    expect(rename).toHaveBeenCalledWith(`${CONTENT}.tmp`, CONTENT)
    expect(fs.files.get(CONTENT)).toBe('{"ok":true,"v":2}')
    expect(fs.files.has(`${CONTENT}.tmp`)).toBe(false)
  })

  it('keep the old file when staging fails', async () => {
    seed()
    vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('disk full'))
    await expect(writePageContent('page', '{"ok":true,"v":2}')).rejects.toThrow('disk full')
    expect(fs.files.get(CONTENT)).toBe('{"ok":true}')
  })

  it('to the same path run one at a time and the last one wins', async () => {
    seed()
    await Promise.all([
      writePageContent('page', '{"v":1}'),
      writePageContent('page', '{"v":2}'),
      writePageContent('page', '{"v":3}'),
    ])
    expect(fs.files.get(CONTENT)).toBe('{"v":3}')
    expect(fs.files.has(`${CONTENT}.tmp`)).toBe(false)
  })

  it('carry on after an earlier write failed', async () => {
    seed()
    vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('disk full'))
    const failed = writePageContent('page', '{"v":1}')
    const next = writePageContent('page', '{"v":2}')
    await expect(failed).rejects.toThrow('disk full')
    await next
    expect(fs.files.get(CONTENT)).toBe('{"v":2}')
  })

  it("don't create a page's folder", async () => {
    await expect(writePageContent('page', '{"v":1}')).rejects.toThrow('no such directory')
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

describe('graph.json', () => {
  const GRAPH = 'root/.yane/graph.json'

  beforeEach(() => fs.dirs.add('root/.yane'))

  it('reads back what was written', async () => {
    await writeGraph({ a: ['b'] })
    expect(await readGraph()).toEqual({ a: ['b'] })
  })

  it('is written atomically, in the app folder', async () => {
    await writeGraph({ a: ['b'] })
    expect(writeTextFile).toHaveBeenCalledWith(`${GRAPH}.tmp`, expect.any(String))
    expect(rename).toHaveBeenCalledWith(`${GRAPH}.tmp`, GRAPH)
    expect(fs.files.has(`${GRAPH}.tmp`)).toBe(false)
  })

  it('reads as null when missing, damaged, locked or of another version', async () => {
    expect(await readGraph()).toBeNull()

    fs.files.set(GRAPH, '{ nope')
    expect(await readGraph()).toBeNull()

    fs.files.set(GRAPH, '{"version":999,"links":{}}')
    expect(await readGraph()).toBeNull()

    fs.locked.add(GRAPH)
    expect(await readGraph()).toBeNull()
  })

  it('does nothing without a filesystem', async () => {
    tauri = false
    expect(await writeGraph({ a: ['b'] })).toBe(false)
    expect(await readGraph()).toBeNull()
    expect(writeTextFile).not.toHaveBeenCalled()
  })
})

describe('removePageFromDisk', () => {
  it('deletes the folder and blocks later writes', async () => {
    fs.dirs.add('root/notes/deleted-1')
    fs.files.set('root/notes/deleted-1/content.json', '{"v":1}')

    await removePageFromDisk('deleted-1')
    expect(isPageRemoved('deleted-1')).toBe(true)
    expect(fs.dirs.has('root/notes/deleted-1')).toBe(false)

    expect(await writePageContent('deleted-1', '{"v":2}')).toBe(false)
    expect(await writePageMeta('deleted-1', createMeta('note'))).toBe(false)
    expect(fs.dirs.has('root/notes/deleted-1')).toBe(false)
    expect(fs.files.size).toBe(0)
  })

  it('blocks writes from the moment it is called', async () => {
    fs.dirs.add('root/notes/deleted-2')
    const removing = removePageFromDisk('deleted-2')
    expect(await writePageContent('deleted-2', '{"v":2}')).toBe(false)
    await removing
    expect(fs.files.size).toBe(0)
  })

  it('waits for a running write so nothing is left behind', async () => {
    const path = 'root/notes/deleted-3/content.json'
    fs.dirs.add('root/notes/deleted-3')

    // Hold the write open until the delete has had every chance to run.
    let finishWrite!: () => void
    vi.mocked(writeTextFile).mockImplementationOnce(async (file, text) => {
      await new Promise<void>((resolve) => { finishWrite = resolve })
      fs.files.set(file as string, text as string)
    })

    const writing = writePageContent('deleted-3', '{"v":1}')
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
