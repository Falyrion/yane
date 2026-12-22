import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => null, onBeforeRootChange: () => () => {} }))

vi.mock('@/features/pages/persistence', () => ({
  readIndex: vi.fn(async () => null),
  writeIndex: vi.fn(async () => true),
  createPageOnDisk: vi.fn(async () => true),
  writePageMeta: vi.fn(async () => true),
  removePageFromDisk: vi.fn(async () => true),
  readGraph: vi.fn(async () => null),
  writeGraph: vi.fn(async () => true),
}))

import { writeGraph } from '@/features/pages/persistence'
import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'
import { useFilesStore } from '@/features/pages/stores/useFileStore'
import { useLinksStore } from '@/features/pages/stores/useLinksStore'
import { syncPageLinks } from './syncPageLinks'

// Two pages in the tree, one of them holding the third under it.
async function setUp() {
  const files = useFilesStore()
  const a = (await files.addPageAtRoot('note'))!.uuid
  const b = (await files.addPageAtRoot('whiteboard'))!.uuid
  const child = (await files.addChildPage(b, 'note'))!.uuid
  return { files, links: useLinksStore(), a, b, child }
}

beforeEach(() => {
  setActivePinia(createPinia())
  setActiveWorkspaceStore(new MemoryWorkspaceStore())
  vi.clearAllMocks()
})

describe('syncPageLinks', () => {
  it("records a page's targets, wherever they are in the tree", async () => {
    const { links, a, b, child } = await setUp()
    await syncPageLinks(a, [b, child])
    expect(links.links[a]).toEqual([b, child].sort())
  })

  it("leaves out targets that don't exist", async () => {
    const { links, a, b } = await setUp()
    await syncPageLinks(a, [b, 'deleted-page'])
    expect(links.links[a]).toEqual([b])
  })

  it("doesn't bring back a link to a deleted page when the note holding its block saves", async () => {
    const { files, links, a, b } = await setUp()
    await syncPageLinks(a, [b])

    files.deleteNode(b)
    expect(links.links).toEqual({})

    await syncPageLinks(a, [b])
    expect(links.links).toEqual({})
  })

  it("doesn't record anything for a page that is gone", async () => {
    const { files, links, a, b } = await setUp()
    files.deleteNode(a)
    vi.mocked(writeGraph).mockClear()

    await syncPageLinks(a, [b])
    expect(links.links).toEqual({})
    expect(writeGraph).not.toHaveBeenCalled()
  })

  it("doesn't reject when graph.json can't be written", async () => {
    const { links, a, b } = await setUp()
    const logged = vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    vi.mocked(writeGraph).mockRejectedValueOnce(new Error('disk full'))

    await expect(syncPageLinks(a, [b])).resolves.toBeUndefined()
    expect(logged).toHaveBeenCalled()
    expect(links.links[a]).toEqual([b])
  })
})
