import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'
import { useLinksStore } from './useLinksStore'

let db: MemoryWorkspaceStore

async function addPages(...uuids: string[]) {
  for (const uuid of uuids) {
    await db.createPage({ uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [], media: [] })
  }
}

beforeEach(async () => {
  setActivePinia(createPinia())
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
  await addPages('a', 'b', 'c', 'd')
})

describe('loading', () => {
  it('holds what the workspace store has', async () => {
    await db.savePageLinks('a', ['b'])
    const store = useLinksStore()
    await store.load()
    expect(store.links).toEqual({ a: ['b'] })
  })

  it('starts empty when the links cannot be read', async () => {
    const store = useLinksStore()
    store.recordPageLinks('old', ['workspace'])
    vi.spyOn(db, 'loadLinks').mockRejectedValueOnce(new Error('disk I/O error'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})

    await store.load()
    expect(store.links).toEqual({})
  })
})

describe('recordPageLinks', () => {
  it('only updates what is held, as the save has stored them already', async () => {
    const store = useLinksStore()
    store.recordPageLinks('a', ['c', 'b'])
    expect(store.links).toEqual({ a: ['b', 'c'] })
    expect(await db.loadLinks()).toEqual({})
  })
})

describe('setPageLinks', () => {
  it('saves the links to the store and holds them', async () => {
    const store = useLinksStore()
    await store.setPageLinks('a', ['b'])
    expect(store.links).toEqual({ a: ['b'] })
    expect(await db.loadLinks()).toEqual({ a: ['b'] })
  })

  it("doesn't save when the page's list is unchanged", async () => {
    const store = useLinksStore()
    await store.setPageLinks('a', ['b', 'c'])
    const saving = vi.spyOn(db, 'savePageLinks')

    await store.setPageLinks('a', ['c', 'b'])
    expect(saving).not.toHaveBeenCalled()
  })

  it('rejects when the store fails, and keeps the links as they were', async () => {
    const store = useLinksStore()
    vi.spyOn(db, 'savePageLinks').mockRejectedValueOnce(new Error('disk full'))
    await expect(store.setPageLinks('a', ['b'])).rejects.toThrow('disk full')
    expect(store.links).toEqual({})
  })

  it("holds nothing for a page the store doesn't have", async () => {
    const store = useLinksStore()
    await store.setPageLinks('gone', ['a'])
    expect(store.links).toEqual({})
  })
})

describe('removePages', () => {
  it('forgets the pages everywhere', () => {
    const store = useLinksStore()
    store.recordPageLinks('a', ['b', 'c'])
    store.recordPageLinks('b', ['a'])

    store.removePages(['b'])
    expect(store.links).toEqual({ a: ['c'] })
  })
})
