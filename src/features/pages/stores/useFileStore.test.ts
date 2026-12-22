import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => null, onBeforeRootChange: () => () => {} }))

vi.mock('@/features/pages/persistence', () => ({
  createPageOnDisk: vi.fn(async () => true),
  readFolderBoards: vi.fn(async (_dir: string, content: string) => ({ content, boards: [] })),
  writePageMeta: vi.fn(async () => true),
  removePageFromDisk: vi.fn(async () => true),
  readFavourites: vi.fn(async () => null),
  writeFavourites: vi.fn(async () => true),
}))

import { MemoryWorkspaceStore, setActiveWorkspaceStore, type PageRow, type WorkspaceStore } from '@/features/storage'
import { createPageOnDisk, readFolderBoards, removePageFromDisk, writePageMeta } from '@/features/pages/persistence'
import { NOTE_INITIAL_CONTENT, WHITEBOARD_INITIAL_CONTENT, createMeta } from '@/features/pages/model/pageFile'
import type { PageNode } from '../model/types'
import { useFavouritesStore } from './useFavouritesStore'
import { useFilesStore } from './useFileStore'
import { useLinksStore } from './useLinksStore'

let db: MemoryWorkspaceStore

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
})

// The tree as nested [uuid, children] pairs, which is easy to compare.
type Shape = (string | [string, Shape])[]
function shape(pages: PageNode[]): Shape {
  return pages.map((page) => (page.children?.length ? [page.uuid, shape(page.children)] : page.uuid))
}

// The tree as a fresh start would load it from the store: what survives a restart.
async function reloaded(): Promise<PageNode[]> {
  setActivePinia(createPinia())
  const store = useFilesStore()
  await store.load()
  return store.pages
}

async function row(uuid: string): Promise<PageRow | undefined> {
  return (await db.loadTree()).find((page) => page.uuid === uuid)
}

describe('creating pages', () => {
  it('writes each type with its own meta and empty body, to its folder and the store', async () => {
    const store = useFilesStore()

    const note = await store.addPageAtRoot('note')
    expect(note?.type).toBe('note')
    expect(createPageOnDisk).toHaveBeenLastCalledWith(note?.uuid, createMeta('note'), undefined)
    expect(await row(note!.uuid)).toMatchObject({ type: 'note', title: createMeta('note').title, icon: null, parentUuid: null })
    expect(await db.loadPage(note!.uuid)).toMatchObject({ content: NOTE_INITIAL_CONTENT })

    const board = await store.addPageAtRoot('whiteboard')
    expect(board?.type).toBe('whiteboard')
    expect(createPageOnDisk).toHaveBeenLastCalledWith(board?.uuid, createMeta('whiteboard'), undefined)
    expect(await row(board!.uuid)).toMatchObject({ type: 'whiteboard' })
    expect(await db.loadPage(board!.uuid)).toMatchObject({ content: WHITEBOARD_INITIAL_CONTENT })
  })

  it("copies a template's icon, and its banner only along with its files", async () => {
    const store = useFilesStore()
    const meta = { version: 1, type: 'note' as const, title: 'Plan', icon: '📅', banner: { file: 'banner.webp', offsetY: 20 } }

    const full = await store.addPageFromTemplate(meta, 'body', 'templates/plan')
    expect(full).toEqual({ uuid: full?.uuid, type: 'note', title: 'Plan', icon: '📅' })
    expect(createPageOnDisk).toHaveBeenLastCalledWith(full?.uuid, meta, 'templates/plan')
    expect(await row(full!.uuid)).toMatchObject({ title: 'Plan', icon: '📅', banner: null })

    const { banner: _, ...withoutBanner } = meta
    const bare = await store.addPageFromTemplate(meta, 'body')
    expect(createPageOnDisk).toHaveBeenLastCalledWith(bare?.uuid, withoutBanner, undefined)
  })

  it("brings a template folder's embedded boards along, with the body pointing at them", async () => {
    const store = useFilesStore()
    vi.mocked(readFolderBoards).mockResolvedValueOnce({
      content: '{"type":"doc","src":"new-board"}',
      boards: [{ uuid: 'new-board', scene: '{"items":[]}', contentVersion: 1 }],
    })

    const page = await store.addPageFromTemplate(createMeta('note'), '{"type":"doc","src":"old-board"}', 'templates/plan')
    expect(readFolderBoards).toHaveBeenCalledWith('templates/plan', '{"type":"doc","src":"old-board"}')
    expect(await db.loadPage(page!.uuid)).toMatchObject({ content: '{"type":"doc","src":"new-board"}' })
    expect(await db.loadBoard('new-board')).toEqual({ scene: '{"items":[]}', contentVersion: 1, pageUuid: page!.uuid })

    await store.addPageFromTemplate(createMeta('note'), 'body')
    expect(readFolderBoards, 'only for a template with a folder').toHaveBeenCalledOnce()
  })

  it("links nothing in when a template folder's boards can't be read", async () => {
    const store = useFilesStore()
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    vi.mocked(readFolderBoards).mockRejectedValueOnce(new Error('not JSON'))

    expect(await store.addPageFromTemplate(createMeta('note'), '{ nope', 'templates/plan')).toBeNull()
    expect(store.pages).toEqual([])
    expect(await db.loadTree()).toEqual([])
    expect(removePageFromDisk).toHaveBeenCalledWith(vi.mocked(createPageOnDisk).mock.lastCall![0])
  })

  it('nests any type under any type, and keeps the nesting after a restart', async () => {
    const store = useFilesStore()

    const board = await store.addPageAtRoot('whiteboard')
    const child = await store.addChildPage(board!.uuid, 'note')
    const grandchild = await store.addChildPage(child!.uuid, 'whiteboard')

    expect(store.findPage(grandchild!.uuid)?.type).toBe('whiteboard')
    const expected = [[board!.uuid, [[child!.uuid, [grandchild!.uuid]]]]]
    expect(shape(store.pages)).toEqual(expected)
    expect(shape(await reloaded())).toEqual(expected)
  })

  it('adds each page after its siblings, in that order after a restart', async () => {
    const store = useFilesStore()
    const pages = []
    for (let i = 0; i < 12; i++) pages.push((await store.addPageAtRoot('note'))!.uuid)
    for (let i = 0; i < 3; i++) await store.addChildPage(pages[0], 'note')

    expect(shape(store.pages).slice(1)).toEqual(pages.slice(1))
    expect(shape(await reloaded())).toEqual(shape(store.pages))
  })

  it('keeps the order of pages created at once', async () => {
    const store = useFilesStore()
    const created = await Promise.all([store.addPageAtRoot('note'), store.addPageAtRoot('whiteboard'), store.addPageAtRoot('note')])

    expect(shape(store.pages)).toEqual(created.map((page) => page!.uuid))
    expect(shape(await reloaded())).toEqual(shape(store.pages))
  })

  it('links nothing into the tree when the files could not be written', async () => {
    const store = useFilesStore()
    vi.mocked(createPageOnDisk).mockRejectedValueOnce(new Error('disk full'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})

    expect(await store.addPageAtRoot('whiteboard')).toBeNull()
    expect(store.pages).toEqual([])
    expect(await db.loadTree()).toEqual([])
    expect(removePageFromDisk).toHaveBeenCalled()
  })

  it('deletes the folder and links nothing in when the store refuses the page', async () => {
    const store = useFilesStore()
    vi.spyOn(db, 'createPage').mockRejectedValueOnce(new Error('locked'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})

    expect(await store.addPageAtRoot('note')).toBeNull()
    expect(store.pages).toEqual([])
    expect(removePageFromDisk).toHaveBeenCalledWith(vi.mocked(createPageOnDisk).mock.lastCall![0])
  })

  it('gives up on a child whose parent is deleted while its files are written', async () => {
    const store = useFilesStore()
    const parent = (await store.addPageAtRoot('note'))!.uuid
    vi.mocked(createPageOnDisk).mockImplementationOnce(async () => {
      store.deleteNode(parent)
      return true
    })

    expect(await store.addChildPage(parent, 'note')).toBeNull()
    expect(store.pages).toEqual([])
    expect(await db.loadTree()).toEqual([])
    expect(removePageFromDisk).toHaveBeenCalledWith(vi.mocked(createPageOnDisk).mock.lastCall![0])
  })

  it('gives up on a child whose parent is deleted while the store saves it', async () => {
    const store = useFilesStore()
    const parent = (await store.addPageAtRoot('note'))!.uuid
    const createPage = db.createPage.bind(db)
    vi.spyOn(db, 'createPage').mockImplementationOnce(async (page) => {
      store.deleteNode(parent)
      return createPage(page)
    })

    expect(await store.addChildPage(parent, 'note')).toBeNull()
    await store.settled()
    expect(store.pages).toEqual([])
    expect(await db.loadTree()).toEqual([])
  })

  it('marks a new note as new until it is first asked about', async () => {
    const store = useFilesStore()

    const note = await store.addPageAtRoot('note')
    const child = await store.addChildPage(note!.uuid, 'note')
    const board = await store.addPageAtRoot('whiteboard')

    expect(store.takeNewNote(note!.uuid)).toBe(true)
    expect(store.takeNewNote(note!.uuid)).toBe(false)
    expect(store.takeNewNote(child!.uuid)).toBe(true)
    expect(store.takeNewNote(board!.uuid)).toBe(false)
  })
})

describe('addImportedPage', () => {
  const meta = { version: 1, type: 'note' as const, title: 'Imported' }

  it('writes the page under the uuid it was given, as the last child of its parent', async () => {
    const store = useFilesStore()
    const parent = await store.addPageAtRoot('note')

    const page = await store.addImportedPage(parent!.uuid, { uuid: 'chosen', meta, content: '{"type":"doc"}' })
    expect(page).toEqual({ uuid: 'chosen', type: 'note', title: 'Imported' })
    expect(createPageOnDisk).toHaveBeenLastCalledWith('chosen', meta, undefined)
    expect(await db.loadPage('chosen')).toMatchObject({ content: '{"type":"doc"}' })
    expect(store.findPage(parent!.uuid)?.children?.map((child) => child.uuid)).toEqual(['chosen'])
    expect(await row('chosen')).toMatchObject({ parentUuid: parent!.uuid, title: 'Imported' })
    // A page made from a file keeps its title rather than opening to be named.
    expect(store.takeNewNote('chosen')).toBe(false)
  })

  it('adds the page at the root without a parent, or once the parent is gone', async () => {
    const store = useFilesStore()
    await store.addImportedPage(null, { uuid: 'a', meta, content: '{}' })
    await store.addImportedPage('gone', { uuid: 'b', meta, content: '{}' })
    expect(shape(store.pages)).toEqual(['a', 'b'])
    expect(shape(await reloaded())).toEqual(['a', 'b'])
  })

  it('deletes the folder and links nothing in when the page could not be written', async () => {
    const store = useFilesStore()
    vi.mocked(createPageOnDisk).mockRejectedValueOnce(new Error('disk full'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    expect(await store.addImportedPage(null, { uuid: 'c', meta, content: '{}' })).toBeNull()
    expect(removePageFromDisk).toHaveBeenCalledWith('c')
    expect(store.pages).toEqual([])
  })
})

describe('setPageMeta', () => {
  it('saves the title and icon to the store, where a restart finds them', async () => {
    const store = useFilesStore()
    const board = await store.addPageAtRoot('whiteboard')

    expect(await store.setPageMeta(board!.uuid, { title: 'Roadmap' })).toBe(true)
    expect(await store.setPageMeta(board!.uuid, { icon: '🎨' })).toBe(true)
    expect(store.findPage(board!.uuid)).toEqual({ uuid: board!.uuid, type: 'whiteboard', title: 'Roadmap', icon: '🎨' })
    expect((await reloaded())[0]).toEqual({ uuid: board!.uuid, type: 'whiteboard', title: 'Roadmap', icon: '🎨' })
    expect(writePageMeta, 'meta.json is only for the banner').not.toHaveBeenCalled()
  })

  it('cuts a long title, and clears the icon when asked', async () => {
    const store = useFilesStore()
    const note = await store.addPageAtRoot('note')
    await store.setPageMeta(note!.uuid, { title: 'x'.repeat(80), icon: '📄' })

    await store.setPageMeta(note!.uuid, { icon: undefined })
    expect(store.findPage(note!.uuid)).toEqual({ uuid: note!.uuid, type: 'note', title: 'x'.repeat(60) })
    expect(await row(note!.uuid)).toMatchObject({ title: 'x'.repeat(60), icon: null })
  })

  it("writes the banner to meta.json, with the page's current title and icon", async () => {
    const store = useFilesStore()
    const note = await store.addPageAtRoot('note')
    await store.setPageMeta(note!.uuid, { title: 'Trip', icon: '🧭' })
    const banner = { file: 'banner.webp', offsetY: 40 }

    expect(await store.setPageMeta(note!.uuid, { banner })).toBe(true)
    expect(writePageMeta).toHaveBeenLastCalledWith(note!.uuid, { version: 1, type: 'note', title: 'Trip', icon: '🧭', banner })

    await store.setPageMeta(note!.uuid, { banner: undefined })
    expect(writePageMeta).toHaveBeenLastCalledWith(note!.uuid, { version: 1, type: 'note', title: 'Trip', icon: '🧭' })
  })

  it('resolves false when something could not be saved, or the page is gone', async () => {
    const store = useFilesStore()
    const note = await store.addPageAtRoot('note')
    vi.spyOn(console, 'error').mockImplementation(() => {})

    vi.mocked(writePageMeta).mockRejectedValueOnce(new Error('locked'))
    expect(await store.setPageMeta(note!.uuid, { banner: { file: 'banner.png', offsetY: 0 } })).toBe(false)

    vi.spyOn(db, 'updatePageMeta').mockRejectedValueOnce(new Error('locked'))
    expect(await store.setPageMeta(note!.uuid, { title: 'X' })).toBe(false)

    expect(await store.setPageMeta('missing', { title: 'X' })).toBe(false)
  })
})

describe('deleteNode', () => {
  it('deletes the page and its subtree from the store and removes their folders', async () => {
    const store = useFilesStore()
    const parent = (await store.addPageAtRoot('note'))!.uuid
    const child = (await store.addChildPage(parent, 'whiteboard'))!.uuid
    const grandchild = (await store.addChildPage(child, 'note'))!.uuid
    const other = (await store.addPageAtRoot('note'))!.uuid

    store.deleteNode(parent)
    expect(shape(store.pages)).toEqual([other])
    for (const uuid of [parent, child, grandchild]) expect(removePageFromDisk).toHaveBeenCalledWith(uuid)

    await store.settled()
    expect(shape(await reloaded())).toEqual([other])
  })

  it('forgets the links of the whole subtree, which the store deletes with it', async () => {
    const store = useFilesStore()
    const links = useLinksStore()
    const parent = (await store.addPageAtRoot('note'))!.uuid
    const child = (await store.addChildPage(parent, 'whiteboard'))!.uuid
    const other = (await store.addPageAtRoot('note'))!.uuid
    await links.setPageLinks(parent, [other])
    await links.setPageLinks(child, [other])
    await links.setPageLinks(other, [parent, child])

    store.deleteNode(parent)

    expect(links.links).toEqual({})
    await store.settled()
    expect(await db.loadLinks()).toEqual({})
  })

  it('keeps the links of pages it has nothing to do with', async () => {
    const store = useFilesStore()
    const links = useLinksStore()
    const gone = (await store.addPageAtRoot('note'))!.uuid
    const a = (await store.addPageAtRoot('note'))!.uuid
    const b = (await store.addPageAtRoot('note'))!.uuid
    await links.setPageLinks(a, [b, gone])

    store.deleteNode(gone)

    expect(links.links).toEqual({ [a]: [b] })
  })

  it('removes the whole subtree from the favourites', async () => {
    const store = useFilesStore()
    const favourites = useFavouritesStore()
    await favourites.load()
    const parent = (await store.addPageAtRoot('note'))!.uuid
    const child = (await store.addChildPage(parent, 'whiteboard'))!.uuid
    const other = (await store.addPageAtRoot('note'))!.uuid
    for (const uuid of [parent, other, child]) favourites.toggle(uuid)

    store.deleteNode(parent)

    expect(favourites.favourites).toEqual([other])
  })
})

describe('findPage', () => {
  it('finds nested pages and returns null for anything else', async () => {
    const store = useFilesStore()
    const parent = await store.addPageAtRoot('note')
    const child = await store.addChildPage(parent!.uuid, 'whiteboard')

    expect(store.findPage(child!.uuid)).toBe(store.pages[0].children?.[0])
    expect(store.findPage('nope')).toBeNull()
  })
})

describe('findPath', () => {
  it('lists the pages from the root down to the page, and follows moves', async () => {
    const store = useFilesStore()
    const a = await store.addPageAtRoot('note')
    const b = await store.addChildPage(a!.uuid, 'note')
    const c = await store.addChildPage(b!.uuid, 'note')
    const other = await store.addPageAtRoot('note')

    expect(store.findPath(c!.uuid)?.map((p) => p.uuid)).toEqual([a!.uuid, b!.uuid, c!.uuid])
    expect(store.findPath('nope')).toBeNull()

    store.moveNode(b!.uuid, other!.uuid, 'inside')
    expect(store.findPath(c!.uuid)?.map((p) => p.uuid)).toEqual([other!.uuid, b!.uuid, c!.uuid])
  })
})

describe('moving pages', () => {
  // Root pages a, b, c, d, and a1, a2 under a.
  async function tree() {
    const store = useFilesStore()
    for (const name of ['a', 'b', 'c', 'd']) {
      await store.addImportedPage(null, { uuid: name, meta: { version: 1, type: 'note', title: name }, content: '{}' })
    }
    for (const name of ['a1', 'a2']) {
      await store.addImportedPage('a', { uuid: name, meta: { version: 1, type: 'note', title: name }, content: '{}' })
    }
    return store
  }

  it('refuses to move a page into itself or anything under it', async () => {
    const store = useFilesStore()
    const a = await store.addPageAtRoot('note')
    const b = await store.addChildPage(a!.uuid, 'note')
    const c = await store.addChildPage(b!.uuid, 'note')

    expect(store.canMoveNode(a!.uuid, a!.uuid, 'inside')).toBe(false)
    expect(store.canMoveNode(a!.uuid, b!.uuid, 'inside')).toBe(false)
    expect(store.canMoveNode(a!.uuid, c!.uuid, 'after')).toBe(false)
    expect(store.canMoveNode(b!.uuid, c!.uuid, 'before')).toBe(false)
    expect(store.canMoveNode(c!.uuid, a!.uuid, 'before')).toBe(true)
    expect(store.canMoveNode(b!.uuid, a!.uuid, 'after')).toBe(true)
    expect(store.canMoveNode('nope', a!.uuid, 'inside')).toBe(false)
    expect(store.canMoveNode(a!.uuid, 'nope', 'inside')).toBe(false)
  })

  it('reorders siblings, and the order survives a restart', async () => {
    const store = await tree()

    store.moveNode('d', 'a', 'before')
    store.moveNode('a', 'c', 'after')
    store.moveNode('b', 'c', 'before') // where it already is
    store.moveNode('a2', 'a1', 'before')

    const expected = ['d', 'b', 'c', ['a', ['a2', 'a1']]]
    expect(shape(store.pages)).toEqual(expected)
    await store.settled()
    expect(shape(await reloaded())).toEqual(expected)
  })

  it('moves pages to other parents with their subtrees, and that survives a restart', async () => {
    const store = await tree()

    store.moveNode('a', 'd', 'inside')
    store.moveNode('b', 'a1', 'after')
    store.moveNode('a2', 'c', 'before')

    const expected = ['a2', 'c', ['d', [['a', ['a1', 'b']]]]]
    expect(shape(store.pages)).toEqual(expected)
    await store.settled()
    expect(shape(await reloaded())).toEqual(expected)
  })

  it('saves only the page that moved, with a key between its new neighbours', async () => {
    const store = await tree()
    const move = vi.spyOn(db, 'movePage')

    store.moveNode('d', 'b', 'before')
    await store.settled()

    expect(move).toHaveBeenCalledOnce()
    const [uuid, parent, key] = move.mock.lastCall!
    expect([uuid, parent]).toEqual(['d', null])
    const keys = Object.fromEntries((await db.loadTree()).map((page) => [page.uuid, page.sortKey]))
    expect(keys.a < key && key < keys.b).toBe(true)
  })

  it('does nothing for a move it refuses', async () => {
    const store = await tree()
    const move = vi.spyOn(db, 'movePage')

    store.moveNode('a', 'a1', 'inside')
    await store.settled()

    expect(move).not.toHaveBeenCalled()
    expect(shape(store.pages)).toEqual([['a', ['a1', 'a2']], 'b', 'c', 'd'])
  })
})

describe('load', () => {
  // A store that only has these rows to give.
  function storeWith(rows: Partial<PageRow>[]) {
    const full = rows.map((r) => ({ type: 'note', title: r.uuid, icon: null, banner: null, parentUuid: null, sortKey: 'a0', createdAt: 0, updatedAt: 0, ...r }))
    setActiveWorkspaceStore({ loadTree: async () => full } as unknown as WorkspaceStore)
  }

  it('orders siblings by their keys, compared code unit by code unit', async () => {
    storeWith([
      { uuid: 'x', sortKey: 'a0V' },
      { uuid: 'y', sortKey: 'Zz' },
      { uuid: 'z', sortKey: 'a0' },
      { uuid: 'z2', sortKey: 'b00', parentUuid: 'z' },
      { uuid: 'z1', sortKey: 'a1', parentUuid: 'z', icon: '🌱' },
    ])
    const store = useFilesStore()
    await store.load()

    expect(shape(store.pages)).toEqual(['y', ['z', ['z1', 'z2']], 'x'])
    expect(store.findPage('z1')).toEqual({ uuid: 'z1', type: 'note', title: 'z1', icon: '🌱' })
    expect(store.findPage('x'), 'no icon key without an icon').toEqual({ uuid: 'x', type: 'note', title: 'x' })
  })

  it('puts a page whose parent is missing at the root rather than losing it', async () => {
    storeWith([{ uuid: 'a', sortKey: 'a0' }, { uuid: 'orphan', sortKey: 'a1', parentUuid: 'gone' }])
    const store = useFilesStore()
    await store.load()
    expect(shape(store.pages)).toEqual(['a', 'orphan'])
  })

  it('loads an empty tree when the store cannot be read', async () => {
    setActiveWorkspaceStore({ loadTree: async () => { throw new Error('locked') } } as unknown as WorkspaceStore)
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const store = useFilesStore()
    await store.load()
    expect(store.pages).toEqual([])
  })
})
