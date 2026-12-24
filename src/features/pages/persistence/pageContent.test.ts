import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, type NewPage } from '@/features/storage'
import { loadPage, readPageView, savePageContent, writePageView } from './pageContent'
import { createMeta } from '@/features/pages/model/pageFile'
import type { PageType } from '@/features/pages/model/types'
import type { TreePage } from './pageContent'

// A media file as the app names them.
const IMG = '00000000-0000-4000-8000-00000000000a.webp'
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

// A media file registered with the store.
async function addMedia(name: string) {
  const ext = name.slice(name.indexOf('.') + 1)
  const kind = ext === 'pdf' ? 'pdf' : ext === 'html' ? 'html' : 'image'
  await store.registerMedia({ uuid: uuidOf(name), kind, ext })
}

const save = (content: string) => ({ content, contentVersion: 1, links: [] })

beforeEach(() => {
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
