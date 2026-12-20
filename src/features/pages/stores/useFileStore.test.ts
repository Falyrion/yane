import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isReactive } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => null }))

vi.mock('@/features/pages/persistence', () => ({
  readIndex: vi.fn(async () => null),
  writeIndex: vi.fn(async () => true),
  createPageOnDisk: vi.fn(async () => true),
  writePageMeta: vi.fn(async () => true),
  removePageFromDisk: vi.fn(async () => true),
  writeGraph: vi.fn(async () => true),
  readFavourites: vi.fn(async () => null),
  writeFavourites: vi.fn(async () => true),
}))

import { createPageOnDisk, removePageFromDisk, writeGraph, writeIndex, writePageMeta } from '@/features/pages/persistence'
import { NOTE_INITIAL_CONTENT, WHITEBOARD_INITIAL_CONTENT, createMeta } from '@/features/pages/model/pageFile'
import { useFavouritesStore } from './useFavouritesStore'
import { useFilesStore } from './useFileStore'
import { useLinksStore } from './useLinksStore'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('creating pages', () => {
  it('writes each type with its own meta and empty body', async () => {
    const store = useFilesStore()

    const note = await store.addPageAtRoot('note')
    expect(note?.type).toBe('note')
    expect(createPageOnDisk).toHaveBeenLastCalledWith(note?.uuid, createMeta('note'), NOTE_INITIAL_CONTENT, undefined)

    const board = await store.addPageAtRoot('whiteboard')
    expect(board?.type).toBe('whiteboard')
    expect(createPageOnDisk).toHaveBeenLastCalledWith(board?.uuid, createMeta('whiteboard'), WHITEBOARD_INITIAL_CONTENT, undefined)
  })

  it("copies a template's icon, and its banner only along with its files", async () => {
    const store = useFilesStore()
    const meta = { version: 1, type: 'note' as const, title: 'Plan', icon: '📅', banner: { file: 'banner.webp', offsetY: 20 } }

    const full = await store.addPageFromTemplate(meta, 'body', 'templates/plan')
    expect(full).toEqual({ uuid: full?.uuid, type: 'note', title: 'Plan', icon: '📅', banner: meta.banner })
    expect(createPageOnDisk).toHaveBeenLastCalledWith(full?.uuid, meta, 'body', 'templates/plan')

    const { banner: _, ...withoutBanner } = meta
    const bare = await store.addPageFromTemplate(meta, 'body')
    expect(bare?.banner).toBeUndefined()
    expect(createPageOnDisk).toHaveBeenLastCalledWith(bare?.uuid, withoutBanner, 'body', undefined)
  })

  it('nests any type under any type', async () => {
    const store = useFilesStore()

    const board = await store.addPageAtRoot('whiteboard')
    const child = await store.addChildPage(board!.uuid, 'note')
    const grandchild = await store.addChildPage(child!.uuid, 'whiteboard')

    expect(store.findPage(grandchild!.uuid)?.type).toBe('whiteboard')
    expect(store.pages[0].children?.[0].children?.[0].uuid).toBe(grandchild!.uuid)
  })

  it('links nothing into the tree when the files could not be written', async () => {
    const store = useFilesStore()
    vi.mocked(createPageOnDisk).mockRejectedValueOnce(new Error('disk full'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})

    expect(await store.addPageAtRoot('whiteboard')).toBeNull()
    expect(store.pages).toEqual([])
    expect(writeIndex).not.toHaveBeenCalled()
    expect(removePageFromDisk).toHaveBeenCalled()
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
    expect(createPageOnDisk).toHaveBeenLastCalledWith('chosen', meta, '{"type":"doc"}', undefined)
    expect(store.findPage(parent!.uuid)?.children?.map((child) => child.uuid)).toEqual(['chosen'])
    // A page made from a file keeps its title rather than opening to be named.
    expect(store.takeNewNote('chosen')).toBe(false)
  })

  it('adds the page at the root without a parent, or once the parent is gone', async () => {
    const store = useFilesStore()
    await store.addImportedPage(null, { uuid: 'a', meta, content: '{}' })
    await store.addImportedPage('gone', { uuid: 'b', meta, content: '{}' })
    expect(store.pages.map((page) => page.uuid)).toEqual(['a', 'b'])
  })

  it('deletes the folder and links nothing in when the page could not be written', async () => {
    const store = useFilesStore()
    vi.mocked(createPageOnDisk).mockRejectedValueOnce(new Error('disk full'))
    expect(await store.addImportedPage(null, { uuid: 'c', meta, content: '{}' })).toBeNull()
    expect(removePageFromDisk).toHaveBeenCalledWith('c')
    expect(store.pages).toEqual([])
  })
})

describe('setPageMeta', () => {
  it("keeps the page's type when saving its title and icon", async () => {
    const store = useFilesStore()
    const board = await store.addPageAtRoot('whiteboard')

    store.setPageMeta(board!.uuid, { title: 'Roadmap' })
    expect(writePageMeta).toHaveBeenLastCalledWith(board!.uuid, { version: 1, type: 'whiteboard', title: 'Roadmap', icon: undefined })

    store.setPageMeta(board!.uuid, { icon: '🎨' })
    expect(writePageMeta).toHaveBeenLastCalledWith(board!.uuid, { version: 1, type: 'whiteboard', title: 'Roadmap', icon: '🎨' })
  })

  it('keeps the banner when the title or icon changes, and drops it when asked', async () => {
    const store = useFilesStore()
    const note = await store.addPageAtRoot('note')
    const banner = { file: 'banner.webp', offsetY: 40 }

    expect(await store.setPageMeta(note!.uuid, { banner })).toBe(true)
    store.setPageMeta(note!.uuid, { title: 'Trip' })
    expect(writePageMeta).toHaveBeenLastCalledWith(note!.uuid, { version: 1, type: 'note', title: 'Trip', banner })
    expect(store.findPage(note!.uuid)?.banner).toEqual(banner)

    store.setPageMeta(note!.uuid, { banner: undefined })
    expect(vi.mocked(writePageMeta).mock.lastCall?.[1].banner).toBeUndefined()
    expect(store.findPage(note!.uuid)?.banner).toBeUndefined()
  })

  it('resolves false when meta.json could not be written', async () => {
    const store = useFilesStore()
    const note = await store.addPageAtRoot('note')
    vi.mocked(writePageMeta).mockRejectedValueOnce(new Error('locked'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})

    expect(await store.setPageMeta(note!.uuid, { title: 'X' })).toBe(false)
    expect(await store.setPageMeta('missing', { title: 'X' })).toBe(false)
  })
})

describe('deleteNode', () => {
  it("removes the whole subtree from the links, and writes graph.json once", async () => {
    const store = useFilesStore()
    const links = useLinksStore()
    const parent = (await store.addPageAtRoot('note'))!.uuid
    const child = (await store.addChildPage(parent, 'whiteboard'))!.uuid
    const other = (await store.addPageAtRoot('note'))!.uuid
    await links.setPageLinks(parent, [other])
    await links.setPageLinks(child, [other])
    await links.setPageLinks(other, [parent, child])
    vi.mocked(writeGraph).mockClear()

    store.deleteNode(parent)

    expect(links.links).toEqual({})
    expect(writeGraph).toHaveBeenCalledOnce()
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

  it('saves the raw tree, not the reactive one', async () => {
    const store = useFilesStore()
    await store.addPageAtRoot('note')

    const saved = vi.mocked(writeIndex).mock.lastCall![0]
    expect(isReactive(saved.pages)).toBe(false)
  })
})
