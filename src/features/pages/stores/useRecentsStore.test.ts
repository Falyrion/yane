import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, settleBackgroundWrites } from '@/features/storage'
import { useRecentsStore } from './useRecentsStore'

let db: MemoryWorkspaceStore
let clock = 0

async function addPages(...uuids: string[]) {
  for (const uuid of uuids) {
    await db.createPage({ uuid, type: 'note', title: uuid, parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [], media: [] })
  }
}

beforeEach(() => {
  clock = 0
  db = new MemoryWorkspaceStore({ now: () => clock++ })
  setActiveWorkspaceStore(db)
  setActivePinia(createPinia())
})

describe('recents', () => {
  it('records opens most recent first and saves them', async () => {
    await addPages('a', 'b')
    const store = useRecentsStore()
    await store.load()
    store.recordOpen('a')
    store.recordOpen('b')
    store.recordOpen('a')
    expect(store.recents).toEqual(['a', 'b'])
    await settleBackgroundWrites()
    expect(await db.loadRecents(30)).toEqual(['a', 'b'])
  })

  it('loads what the store has, at most 30', async () => {
    const pages = Array.from({ length: 35 }, (_, i) => `p${i}`)
    await addPages(...pages)
    for (const uuid of pages) await db.recordOpen(uuid, 100)
    const store = useRecentsStore()
    await store.load()
    expect(store.recents).toHaveLength(30)
    expect(store.recents[0]).toBe('p34')
  })

  it('keeps 30 in memory too', async () => {
    const store = useRecentsStore()
    for (let i = 0; i < 35; i++) store.recordOpen(`p${i}`)
    expect(store.recents).toHaveLength(30)
    expect(store.recents[0]).toBe('p34')
  })

  it('is empty when the list can\'t be read', async () => {
    vi.spyOn(db, 'loadRecents').mockRejectedValueOnce(new Error('locked'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = useRecentsStore()
    store.recents = ['old']
    await store.load()
    expect(store.recents).toEqual([])
  })
})
