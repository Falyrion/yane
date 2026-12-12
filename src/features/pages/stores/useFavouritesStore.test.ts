import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

let root: string | null = 'one'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => root }))
vi.mock('@/features/pages/persistence', () => ({
  readFavourites: vi.fn(async () => null),
  writeFavourites: vi.fn(async () => true),
}))

import { readFavourites, writeFavourites } from '@/features/pages/persistence'
import { useFavouritesStore } from './useFavouritesStore'

// A store that has loaded `saved` from the active workspace.
async function loaded(saved: string[] | null = null) {
  vi.mocked(readFavourites).mockResolvedValueOnce(saved)
  const store = useFavouritesStore()
  await store.load()
  return store
}

beforeEach(() => {
  root = 'one'
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('toggle', () => {
  it('adds pages in order and saves them', async () => {
    const store = await loaded(['a'])
    store.toggle('b')
    expect(store.favourites).toEqual(['a', 'b'])
    expect(store.isFavourite('b')).toBe(true)
    expect(writeFavourites).toHaveBeenLastCalledWith(['a', 'b'])
  })

  it('removes a page that is already a favourite', async () => {
    const store = await loaded(['a', 'b'])
    store.toggle('a')
    expect(store.favourites).toEqual(['b'])
    expect(store.isFavourite('a')).toBe(false)
    expect(writeFavourites).toHaveBeenLastCalledWith(['b'])
  })

  it('starts a new list when there was no usable file', async () => {
    const store = await loaded(null)
    store.toggle('a')
    expect(writeFavourites).toHaveBeenLastCalledWith(['a'])
  })

  it('has no limit', async () => {
    const store = await loaded()
    for (let i = 0; i < 100; i++) store.toggle(`page-${i}`)
    expect(store.favourites).toHaveLength(100)
  })

  it('works outside Tauri, where no workspace is active', async () => {
    root = null
    const store = await loaded()
    store.toggle('a')
    expect(store.favourites).toEqual(['a'])
  })
})

describe('switching workspaces', () => {
  it("doesn't save the old list into the next workspace", async () => {
    const store = await loaded(['a'])
    root = 'two'
    store.toggle('b')
    expect(store.favourites).toEqual(['a'])
    expect(writeFavourites).not.toHaveBeenCalled()

    vi.mocked(readFavourites).mockResolvedValueOnce(['x'])
    await store.load()
    store.toggle('y')
    expect(writeFavourites).toHaveBeenLastCalledWith(['x', 'y'])
  })

  it('drops a list read for a workspace that is no longer active', async () => {
    const store = await loaded(['a'])
    root = 'two'
    vi.mocked(readFavourites).mockResolvedValueOnce(['x'])
    const loading = store.load()
    root = 'three'
    await loading
    expect(store.favourites).toEqual(['a'])
  })
})

describe('removePages', () => {
  it('removes every given page and saves once', async () => {
    const store = await loaded(['a', 'b', 'c'])
    store.removePages(['a', 'c', 'z'])
    expect(store.favourites).toEqual(['b'])
    expect(writeFavourites).toHaveBeenCalledOnce()
  })

  it("doesn't save when none of them is a favourite", async () => {
    const store = await loaded(['a'])
    store.removePages(['z'])
    expect(writeFavourites).not.toHaveBeenCalled()
  })
})
