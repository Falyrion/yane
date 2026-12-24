import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => 'root', onBeforeRootChange: () => () => {} }))
vi.mock('@/features/pages/persistence/pageBundle', () => ({ importBundle: vi.fn() }))

import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'
import { loadPageDates } from './pageDates'
import { trackPendingEdits } from './pendingEdits'
import { useFilesStore } from '@/features/pages/stores/useFilesStore'

let db: MemoryWorkspaceStore
let clock: number

beforeEach(async () => {
  setActivePinia(createPinia())
  clock = 1000
  db = new MemoryWorkspaceStore({ now: () => clock })
  setActiveWorkspaceStore(db)
  await db.createPage({ uuid: 'p1', type: 'note', title: 'p1', parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [] })
  await useFilesStore().load()
  clock = 2000
})

afterEach(() => {
  setActiveWorkspaceStore(null)
  vi.restoreAllMocks()
})

describe('loadPageDates', () => {
  it('reads when a page was created and last edited', async () => {
    expect(await loadPageDates('p1')).toEqual({ createdAt: 1000, updatedAt: 1000 })
  })

  it('counts an edit the editor has not saved yet', async () => {
    const stop = trackPendingEdits(async () => {
      await db.savePageContent('p1', { content: '{"v":2}', contentVersion: 1, links: [] })
    })
    expect(await loadPageDates('p1')).toEqual({ createdAt: 1000, updatedAt: 2000 })
    stop()
  })

  it('counts a new title that is still being saved', async () => {
    void useFilesStore().setPageMeta('p1', { title: 'Renamed' })
    expect(await loadPageDates('p1')).toEqual({ createdAt: 1000, updatedAt: 2000 })
  })

  it('has none for a page that is gone or cannot be read', async () => {
    expect(await loadPageDates('gone')).toBeNull()

    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db, 'loadPageRow').mockRejectedValue(new Error('locked'))
    expect(await loadPageDates('p1')).toBeNull()
  })
})
