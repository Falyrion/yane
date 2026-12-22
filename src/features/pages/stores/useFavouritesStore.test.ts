import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

let root: string | null = 'one'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => root }))

import { MemoryWorkspaceStore, setActiveWorkspaceStore, settleBackgroundWrites } from '@/features/storage'
import { useFavouritesStore } from './useFavouritesStore'

let db: MemoryWorkspaceStore

// Adds pages to the workspace store, favourites among them, and loads the store.
async function loaded(favourites: string[] = [], others: string[] = []) {
  for (const uuid of [...favourites, ...others]) {
    await db.createPage({ uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [], media: [] })
  }
  for (const [i, uuid] of favourites.entries()) await db.addFavourite(uuid, `a${i}`)
  const store = useFavouritesStore()
  await store.load()
  return store
}

async function saved(): Promise<string[]> {
  await settleBackgroundWrites()
  return (await db.loadFavourites()).map((row) => row.uuid)
}

beforeEach(() => {
  root = 'one'
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
  setActivePinia(createPinia())
})

describe('toggle', () => {
  it('adds pages at the end and saves them', async () => {
    const store = await loaded(['a', 'b'], ['c', 'd'])
    store.toggle('c')
    store.toggle('d')
    expect(store.favourites).toEqual(['a', 'b', 'c', 'd'])
    expect(store.isFavourite('c')).toBe(true)
    expect(await saved()).toEqual(['a', 'b', 'c', 'd'])
    // Each after the one before, not only in the order they were added.
    const keys = (await db.loadFavourites()).map((row) => row.sortKey)
    expect([...keys].sort()).toEqual(keys)
    expect(new Set(keys).size).toBe(4)
  })

  it('removes a page that is already a favourite', async () => {
    const store = await loaded(['a', 'b'])
    store.toggle('a')
    expect(store.favourites).toEqual(['b'])
    expect(store.isFavourite('a')).toBe(false)
    expect(await saved()).toEqual(['b'])
  })

  it('adds after the last one again once it was removed', async () => {
    const store = await loaded(['a', 'b'])
    store.toggle('b')
    store.toggle('b')
    expect(await saved()).toEqual(['a', 'b'])
  })

  it('starts an empty list when the stored one can\'t be read', async () => {
    vi.spyOn(db, 'loadFavourites').mockRejectedValueOnce(new Error('locked'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = await loaded(['a'], ['b'])
    expect(store.favourites).toEqual([])
    store.toggle('b')
    expect(await saved()).toEqual(['a', 'b'])
  })

  it('has no limit', async () => {
    const pages = Array.from({ length: 100 }, (_, i) => `page-${i}`)
    const store = await loaded([], pages)
    for (const uuid of pages) store.toggle(uuid)
    expect(store.favourites).toHaveLength(100)
    expect(await saved()).toEqual(pages)
  })

  it('works in the browser demo, where no workspace folder is active', async () => {
    root = null
    const store = await loaded([], ['a'])
    store.toggle('a')
    expect(await saved()).toEqual(['a'])
  })
})

describe('switching workspaces', () => {
  it("doesn't save into the next workspace", async () => {
    const store = await loaded(['a'], ['b'])
    root = 'two'
    store.toggle('b')
    expect(store.favourites).toEqual(['a'])
    expect(await saved()).toEqual(['a'])
  })

  it('drops a list read for a workspace that is no longer active', async () => {
    const store = await loaded(['a'])
    root = 'two'
    const loading = store.load()
    root = 'three'
    await loading
    root = 'one'
    store.toggle('a')
    expect(await saved()).toEqual([])
  })
})

describe('removePages', () => {
  it('forgets every given page without saving', async () => {
    const store = await loaded(['a', 'b', 'c'])
    const remove = vi.spyOn(db, 'removeFavourite')
    store.removePages(['a', 'c', 'z'])
    expect(store.favourites).toEqual(['b'])
    expect(remove).not.toHaveBeenCalled()
  })
})
