import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => null, onBeforeRootChange: () => () => {} }))

// Making a page from a template reaches the media feature, whose index holds components.
vi.mock('@/features/pages/persistence/pageBundle', () => ({ importBundle: vi.fn() }))
vi.mock('@/features/pages/persistence/pageContent', () => ({
  removePageFromDisk: vi.fn(async () => true),
}))

import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'
import { useFilesStore } from '@/features/pages/stores/useFilesStore'
import { useLinksStore } from '@/features/pages/stores/useLinksStore'
import { existingTargets, syncPageLinks } from './syncPageLinks'

let db: MemoryWorkspaceStore

// Two pages in the tree, one of them holding the third under it.
async function setUp() {
  const files = useFilesStore()
  const a = (await files.addPageAtRoot('note'))!.uuid
  const b = (await files.addPageAtRoot('whiteboard'))!.uuid
  const child = (await files.addChildPage(b, 'note'))!.uuid
  await files.settled()
  return { files, links: useLinksStore(), a, b, child }
}

beforeEach(() => {
  setActivePinia(createPinia())
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
})

describe('existingTargets', () => {
  it('keeps the targets that are pages in the tree', async () => {
    const { b, child } = await setUp()
    expect(existingTargets([b, 'gone', child])).toEqual([b, child])
  })
})

describe('syncPageLinks', () => {
  it("saves a page's targets, wherever they are in the tree", async () => {
    const { links, a, b, child } = await setUp()
    await syncPageLinks(a, [b, child])
    expect(links.links[a]).toEqual([b, child].sort())
    expect((await db.loadLinks())[a]).toEqual([b, child].sort())
  })

  it("leaves out targets that don't exist", async () => {
    const { links, a, b } = await setUp()
    await syncPageLinks(a, [b, 'deleted-page'])
    expect(links.links[a]).toEqual([b])
  })

  it("doesn't save links that are as recorded already", async () => {
    const { a, b } = await setUp()
    await syncPageLinks(a, [b])
    const saving = vi.spyOn(db, 'savePageLinks')

    await syncPageLinks(a, [b])
    expect(saving).not.toHaveBeenCalled()
  })

  it("doesn't bring back a link to a deleted page when the note holding its block opens", async () => {
    const { files, links, a, b } = await setUp()
    await syncPageLinks(a, [b])

    files.deleteNode(b)
    expect(links.links).toEqual({})

    await syncPageLinks(a, [b])
    await files.settled()
    expect(links.links).toEqual({})
    expect(await db.loadLinks()).toEqual({})
  })

  it("doesn't save anything for a page that is gone", async () => {
    const { files, links, a, b } = await setUp()
    files.deleteNode(a)
    const saving = vi.spyOn(db, 'savePageLinks')

    await syncPageLinks(a, [b])
    expect(links.links).toEqual({})
    expect(saving).not.toHaveBeenCalled()
  })

  it("doesn't reject when the links can't be saved", async () => {
    const { links, a, b } = await setUp()
    const logged = vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    vi.spyOn(db, 'savePageLinks').mockRejectedValueOnce(new Error('disk full'))

    await expect(syncPageLinks(a, [b])).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalled()
    expect(links.links).toEqual({})
  })
})
