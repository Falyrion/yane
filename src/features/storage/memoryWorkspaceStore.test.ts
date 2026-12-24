// The rules of a workspace store (see workspaceStore.ts), checked on the in-memory one.
// The workspace database in Rust must pass the same cases (src-tauri/src/db).

import { beforeEach, describe, expect, it } from 'vitest'
import { MemoryWorkspaceStore } from './memoryWorkspaceStore'
import type { NewPage } from './workspaceStore'

let clock = 1000
let store: MemoryWorkspaceStore

beforeEach(() => {
  clock = 1000
  store = new MemoryWorkspaceStore({ now: () => clock })
})

// A note with an empty body, under `parentUuid`.
function newPage(uuid: string, parentUuid: string | null = null, extra: Partial<NewPage> = {}): NewPage {
  return { uuid, type: 'note', title: uuid, parentUuid, sortKey: 'a0', content: '{}', contentVersion: 1, links: [], ...extra }
}

async function addPages(...pages: [uuid: string, parent?: string | null][]) {
  for (const [uuid, parent = null] of pages) await store.createPage(newPage(uuid, parent))
}

const save = (content = '{}', links: string[] = []) => ({ content, contentVersion: 1, links })

// A media file as the app names them.
const IMG = '00000000-0000-4000-8000-000000000001'

async function uuids() {
  return (await store.loadTree()).map((row) => row.uuid).sort()
}

async function registerImage(uuid: string) {
  await store.registerMedia({ uuid, kind: 'image', ext: 'webp' })
}

// ---------------------------------------------------------------------------
// Pages and the tree
// ---------------------------------------------------------------------------

describe('createPage', () => {
  it('creates a page with its metadata, content and times', async () => {
    const row = await store.createPage(newPage('p1', null, { icon: '📄', content: '{"type":"doc"}' }))
    expect(row).toEqual({
      uuid: 'p1', type: 'note', title: 'p1', icon: '📄', banner: null, parentUuid: null, sortKey: 'a0', createdAt: 1000, updatedAt: 1000,
    })
    expect(await store.loadPage('p1')).toEqual({ status: 'ok', page: row, content: '{"type":"doc"}', contentVersion: 1 })
  })

  it('returns null when the parent does not exist', async () => {
    expect(await store.createPage(newPage('child', 'gone'))).toBeNull()
    expect(await uuids()).toEqual([])
  })

  it('refuses a uuid that is taken', async () => {
    await addPages(['p1'])
    await expect(store.createPage(newPage('p1'))).rejects.toThrow()
  })

  it('refuses a banner that is not a registered image', async () => {
    await store.registerMedia({ uuid: IMG, kind: 'pdf', ext: 'pdf' })
    for (const file of [`${IMG}.webp`, `${IMG}.pdf`, 'gone']) {
      await expect(store.createPage(newPage('p1', null, { banner: { file, offsetY: 0 } }))).rejects.toThrow()
    }
    expect(await uuids()).toEqual([])
  })

  it('keeps a banner by its file name', async () => {
    await registerImage(IMG)
    const row = await store.createPage(newPage('p1', null, { banner: { file: `${IMG}.webp`, offsetY: 20 } }))
    expect(row?.banner).toEqual({ file: `${IMG}.webp`, offsetY: 20 })
  })

  it('stores its links and boards with it', async () => {
    await addPages(['target'])
    await store.createPage(newPage('p1', null, {
      links: ['target', 'gone'],
      boards: [{ uuid: 'b1', scene: '{"items":[]}', contentVersion: 1 }],
    }))

    expect(await store.loadLinks()).toEqual({ p1: ['target'] })
    expect(await store.loadBoard('b1')).toEqual({ scene: '{"items":[]}', contentVersion: 1, pageUuid: 'p1' })
  })
})

describe('updatePageMeta', () => {
  it('changes only the fields given and counts as a change', async () => {
    await store.createPage(newPage('p1', null, { icon: '📄' }))
    clock = 2000

    const row = await store.updatePageMeta('p1', { title: 'Renamed' })
    expect(row).toMatchObject({ title: 'Renamed', icon: '📄', updatedAt: 2000, createdAt: 1000 })
    expect(await store.updatePageMeta('p1', { icon: null })).toMatchObject({ title: 'Renamed', icon: null })
  })

  it('returns null for a page that does not exist', async () => {
    expect(await store.updatePageMeta('gone', { title: 'x' })).toBeNull()
  })

  it('refuses a banner that is not a registered image', async () => {
    await addPages(['p1'])
    await expect(store.updatePageMeta('p1', { banner: { file: `${IMG}.webp`, offsetY: 0 } })).rejects.toThrow()
  })

  it('sets and clears a banner', async () => {
    await addPages(['p1'])
    await registerImage(IMG)
    expect((await store.updatePageMeta('p1', { banner: { file: `${IMG}.webp`, offsetY: 50 } }))?.banner).toEqual({ file: `${IMG}.webp`, offsetY: 50 })
    expect((await store.updatePageMeta('p1', { banner: null }))?.banner).toBeNull()
  })
})

describe('movePage', () => {
  beforeEach(async () => {
    await addPages(['a'], ['b'], ['a1', 'a'], ['a11', 'a1'])
  })

  it('moves a page under another one, keeping its update time', async () => {
    clock = 5000
    expect(await store.movePage('b', 'a1', 'b0')).toBe(true)
    const b = (await store.loadTree()).find((row) => row.uuid === 'b')
    expect(b).toMatchObject({ parentUuid: 'a1', sortKey: 'b0', updatedAt: 1000 })
  })

  it('moves a page to the tree root', async () => {
    expect(await store.movePage('a11', null, 'z0')).toBe(true)
    expect((await store.loadTree()).find((row) => row.uuid === 'a11')?.parentUuid).toBeNull()
  })

  it('refuses to move a page into itself or below itself', async () => {
    expect(await store.movePage('a', 'a', 'a0')).toBe(false)
    expect(await store.movePage('a', 'a11', 'a0')).toBe(false)
    expect((await store.loadTree()).find((row) => row.uuid === 'a')?.parentUuid).toBeNull()
  })

  it('refuses a page or a parent that does not exist', async () => {
    expect(await store.movePage('gone', null, 'a0')).toBe(false)
    expect(await store.movePage('a', 'gone', 'a0')).toBe(false)
  })
})

describe('deletePage', () => {
  it('deletes the page and its whole subtree, and returns their uuids', async () => {
    await addPages(['a'], ['a1', 'a'], ['a11', 'a1'], ['b'])
    expect((await store.deletePage('a')).sort()).toEqual(['a', 'a1', 'a11'])
    expect(await uuids()).toEqual(['b'])
  })

  it('returns an empty list for a page that does not exist', async () => {
    expect(await store.deletePage('gone')).toEqual([])
  })

  it('deletes everything that belongs to the deleted pages', async () => {
    await addPages(['a'], ['a1', 'a'], ['b'])
    await store.savePageContent('b', save('{}', ['a1']))
    await store.savePageContent('a1', save('{}', ['b']))
    await store.saveBoard('a1', 'board', { scene: '{}', contentVersion: 1 })
    await store.addFavourite('a1', 'a0')
    await store.recordOpen('a1', 30)
    await store.savePageView('a1', { zoom: 2 })

    await store.deletePage('a')

    expect(await store.loadLinks()).toEqual({})
    expect(await store.loadBoard('board')).toBeNull()
    expect(await store.loadFavourites()).toEqual([])
    expect(await store.loadRecents(30)).toEqual([])
    expect(await store.loadPageView('a1')).toBeNull()
    expect(await store.loadPage('a1')).toEqual({ status: 'missing' })
  })
})

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

describe('savePageContent', () => {
  it('replaces the body and counts as a change', async () => {
    await addPages(['p1'])
    clock = 3000
    expect(await store.savePageContent('p1', { content: '{"v":2}', contentVersion: 2, links: [] })).toBe(true)

    const loaded = await store.loadPage('p1')
    expect(loaded).toMatchObject({ status: 'ok', content: '{"v":2}', contentVersion: 2, page: { updatedAt: 3000 } })
  })

  it('never brings a deleted page back', async () => {
    await addPages(['p1'])
    await store.deletePage('p1')
    expect(await store.savePageContent('p1', save('{"late":true}'))).toBe(false)
    expect(await store.loadPage('p1')).toEqual({ status: 'missing' })
    expect(await uuids()).toEqual([])
  })

  it('replaces the links, without missing targets or the page itself', async () => {
    await addPages(['p1'], ['p2'], ['p3'])
    await store.savePageContent('p1', save('{}', ['p3', 'p2', 'p2', 'p1', 'gone']))
    expect(await store.loadLinks()).toEqual({ p1: ['p2', 'p3'] })

    await store.savePageContent('p1', save('{}', ['p3']))
    expect(await store.loadLinks()).toEqual({ p1: ['p3'] })

    await store.savePageContent('p1', save('{}', []))
    expect(await store.loadLinks()).toEqual({})
  })
})

describe('savePageLinks', () => {
  it('replaces only the links, without counting as a change', async () => {
    await addPages(['p1'], ['p2'])
    clock = 3000
    expect(await store.savePageLinks('p1', ['p2', 'gone', 'p1'])).toBe(true)
    expect(await store.loadLinks()).toEqual({ p1: ['p2'] })
    expect(await store.loadPage('p1')).toMatchObject({ content: '{}', page: { updatedAt: 1000 } })
  })

  it('refuses a page that does not exist', async () => {
    await addPages(['p1'])
    expect(await store.savePageLinks('gone', ['p1'])).toBe(false)
    expect(await store.loadLinks()).toEqual({})
  })
})

// ---------------------------------------------------------------------------
// Boards embedded in notes
// ---------------------------------------------------------------------------

describe('embedded boards', () => {
  beforeEach(async () => {
    await addPages(['note'], ['other'])
  })

  it('creates a board on its first save and replaces it after', async () => {
    expect(await store.loadBoard('b1')).toBeNull()
    expect(await store.saveBoard('note', 'b1', { scene: '1', contentVersion: 1 })).toBe(true)
    expect(await store.saveBoard('note', 'b1', { scene: '2', contentVersion: 1 })).toBe(true)
    expect(await store.loadBoard('b1')).toEqual({ scene: '2', contentVersion: 1, pageUuid: 'note' })
  })

  it('refuses a page that does not exist, or a board of another page', async () => {
    await store.saveBoard('note', 'b1', { scene: '1', contentVersion: 1 })
    expect(await store.saveBoard('gone', 'b2', { scene: '1', contentVersion: 1 })).toBe(false)
    expect(await store.saveBoard('other', 'b1', { scene: 'stolen', contentVersion: 1 })).toBe(false)
    expect(await store.loadBoard('b2')).toBeNull()
    expect(await store.loadBoard('b1')).toEqual({ scene: '1', contentVersion: 1, pageUuid: 'note' })
  })

  it('counts a save as a change to its note', async () => {
    clock = 2000
    await store.saveBoard('note', 'b1', { scene: '1', contentVersion: 1 })
    clock = 3000
    await store.saveBoard('other', 'b1', { scene: 'stolen', contentVersion: 1 })

    expect(await store.loadPageRow('note')).toMatchObject({ createdAt: 1000, updatedAt: 2000 })
    expect(await store.loadPageRow('other')).toMatchObject({ createdAt: 1000, updatedAt: 1000 })
    expect(await store.loadPageRow('gone')).toBeNull()
  })

  it('deletes only the boards of that page that are not kept', async () => {
    await store.saveBoard('note', 'keep', { scene: '', contentVersion: 1 })
    await store.saveBoard('note', 'drop', { scene: '', contentVersion: 1 })
    await store.saveBoard('other', 'foreign', { scene: '', contentVersion: 1 })

    await store.deleteBoardsExcept('note', ['keep'])
    expect(await store.loadBoard('keep')).not.toBeNull()
    expect(await store.loadBoard('drop')).toBeNull()
    expect(await store.loadBoard('foreign')).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Favourites
// ---------------------------------------------------------------------------

describe('favourites', () => {
  it('lists favourites by their sort keys, compared code unit by code unit', async () => {
    await addPages(['p1'], ['p2'], ['p3'])
    await store.addFavourite('p1', 'a1')
    await store.addFavourite('p2', 'Z') // 'Z' sorts before 'a' by code unit, after it by locale
    await store.addFavourite('p3', 'a0V')
    expect(await store.loadFavourites()).toEqual([
      { uuid: 'p2', sortKey: 'Z' },
      { uuid: 'p3', sortKey: 'a0V' },
      { uuid: 'p1', sortKey: 'a1' },
    ])
  })

  it('moves a favourite that is added again, and removes one', async () => {
    await addPages(['p1'], ['p2'])
    await store.addFavourite('p1', 'a0')
    await store.addFavourite('p2', 'a1')
    await store.addFavourite('p1', 'a2')
    expect((await store.loadFavourites()).map((f) => f.uuid)).toEqual(['p2', 'p1'])

    await store.removeFavourite('p2')
    expect((await store.loadFavourites()).map((f) => f.uuid)).toEqual(['p1'])
  })

  it('refuses a page that does not exist', async () => {
    expect(await store.addFavourite('gone', 'a0')).toBe(false)
    expect(await store.loadFavourites()).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Device state
// ---------------------------------------------------------------------------

describe('recents', () => {
  it('lists the most recent first and keeps only as many as asked', async () => {
    await addPages(['p1'], ['p2'], ['p3'])
    await store.recordOpen('p1', 2)
    clock++
    await store.recordOpen('p2', 2)
    clock++
    await store.recordOpen('p3', 2)
    expect(await store.loadRecents(10)).toEqual(['p3', 'p2'])

    clock++
    await store.recordOpen('p2', 2)
    expect(await store.loadRecents(10)).toEqual(['p2', 'p3'])
    expect(await store.loadRecents(1)).toEqual(['p2'])
  })

  it('keeps the order of opens in the same millisecond', async () => {
    await addPages(['p1'], ['p2'])
    await store.recordOpen('p1', 30)
    await store.recordOpen('p2', 30)
    expect(await store.loadRecents(30)).toEqual(['p2', 'p1'])
  })

  it('ignores a page that does not exist', async () => {
    await store.recordOpen('gone', 30)
    expect(await store.loadRecents(30)).toEqual([])
  })
})

describe('JSON values', () => {
  it('round-trips views, device state and settings as copies', async () => {
    await addPages(['p1'])
    const view = { camera: { x: 1, y: 2, zoom: 1.5 } }
    expect(await store.savePageView('p1', view)).toBe(true)
    view.camera.x = 99
    expect(await store.loadPageView('p1')).toEqual({ camera: { x: 1, y: 2, zoom: 1.5 } })

    await store.saveLocalState('tabs', { tabs: ['/graph'], active: 0 })
    expect(await store.loadLocalState('tabs')).toEqual({ tabs: ['/graph'], active: 0 })
    expect(await store.loadLocalState('missing')).toBeNull()
  })

  it('drops undefined fields, as serializing does', async () => {
    await store.saveLocalState('x', { kept: 1, dropped: undefined } as never)
    expect(await store.loadLocalState('x')).toEqual({ kept: 1 })
  })

  it('refuses a view for a page that does not exist', async () => {
    expect(await store.savePageView('gone', {})).toBe(false)
  })

  it('saves settings one by one, leaving the others as they are', async () => {
    await store.saveSettings({ theme: 'dark', optimizeImages: true })
    await store.saveSettings({ theme: 'light' })
    expect(await store.loadSettings()).toEqual({ theme: 'light', optimizeImages: true })
  })
})

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

describe('media', () => {
  it('registers a file once, leaving a known uuid as it is', async () => {
    await registerImage(IMG)
    await store.registerMedia({ uuid: IMG, kind: 'image', ext: 'png' })
    await addPages(['p1'])
    await expect(store.updatePageMeta('p1', { banner: { file: `${IMG}.png`, offsetY: 0 } })).rejects.toThrow()
    await store.updatePageMeta('p1', { banner: { file: `${IMG}.webp`, offsetY: 0 } })
  })

  it('refuses what the database would not take as a media file', async () => {
    for (const media of [
      { uuid: 'img', kind: 'image', ext: 'webp' },
      { uuid: IMG, kind: 'video', ext: 'mp4' },
      { uuid: IMG, kind: 'image', ext: 'WEBP' },
      { uuid: IMG, kind: 'image', ext: '' },
    ] as const) {
      await expect(store.registerMedia({ ...media } as never)).rejects.toThrow()
    }
  })
})

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

describe('searchPages', () => {
  const doc = (...blocks: unknown[]) => JSON.stringify({ type: 'doc', content: blocks })
  const paragraph = (...texts: string[]) => ({ type: 'paragraph', content: texts.map((text) => ({ type: 'text', text })) })
  const found = async (typed: string, limit = 25) => (await store.searchPages(typed, limit)).map((hit) => hit.uuid)
  const plain = (parts: { text: string }[]) => parts.map((part) => part.text).join('')

  it('finds pages with every word across title and content, titles first', async () => {
    await store.createPage(newPage('body', null, { title: 'Plans', content: doc(paragraph('the budget for Q3')) }))
    await store.createPage(newPage('title', null, { title: 'Budget', content: doc(paragraph('numbers for Q3')) }))
    await store.createPage(newPage('other', null, { title: 'Budget' }))
    expect(await found('budg q3')).toEqual(['title', 'body'])
    expect(await found('udget')).toEqual([])
    expect(await found('budget', 1)).toHaveLength(1)
  })

  it('matches whatever the case and accents, and takes anything typed', async () => {
    await store.createPage(newPage('p1', null, { content: doc(paragraph('Müller uses C++')) }))
    for (const typed of ['MULLER', 'müll', 'C++', '"muller', 'uses ++']) expect(await found(typed)).toEqual(['p1'])
    for (const typed of ['', ' ', '"', '++']) expect(await found(typed)).toEqual([])
  })

  it('reads blocks apart, formatted words whole, and the text on boards', async () => {
    const scene = JSON.stringify({ shapes: [{ type: 'pen' }, { type: 'text', text: 'label' }] })
    await store.createPage(newPage('note', null, {
      content: doc(paragraph('no', 'te', 'book'), paragraph('second')),
      boards: [{ uuid: 'b1', scene, contentVersion: 1 }],
    }))
    const items = [{ type: 'stickyNote', text: 'first' }, { type: 'rect', text: 'shape' }]
    await store.createPage(newPage('board', null, { type: 'whiteboard', content: JSON.stringify({ version: 1, items }) }))
    expect(await found('notebook')).toEqual(['note'])
    expect(await found('second')).toEqual(['note'])
    expect(await found('label')).toEqual(['note'])
    expect(await found('shape')).toEqual(['board'])

    await store.savePageContent('note', save('{ damaged'))
    expect(await found('notebook')).toEqual([])
  })

  it('shows what was found and where', async () => {
    const long = `${'before '.repeat(50)}the budget plan ${'after '.repeat(50)}`
    await store.createPage(newPage('p1', null, { title: 'My budget', content: doc(paragraph(long)) }))
    await store.createPage(newPage('p2', null, { title: 'Holiday', content: doc(paragraph('First'), paragraph('line')) }))

    const [hit] = await store.searchPages('budg', 25)
    expect(hit.title).toEqual([{ text: 'My ', hit: false }, { text: 'budget', hit: true }])
    expect(plain(hit.snippet)).toMatch(/^….*the budget plan.*…$/)
    expect(hit.snippet.filter((part) => part.hit)).toEqual([{ text: 'budget', hit: true }])

    // Only the title has it: the snippet is the beginning of the content.
    expect((await store.searchPages('holiday', 25))[0].snippet).toEqual([{ text: 'First line', hit: false }])
  })
})
