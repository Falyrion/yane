import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/shared/platform', () => ({ isTauri: () => false }))
vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => 'root', onBeforeRootChange: () => () => {} }))
vi.mock('@/features/pages/persistence/pageBundle', () => ({ importBundle: vi.fn() }))
vi.mock('vue-i18n', async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key }) }))

import { MemoryWorkspaceStore, setActiveWorkspaceStore, type SearchHit } from '@/features/storage'
import { trackPendingEdits } from '@/features/pages/persistence/pendingEdits'
import { useFilesStore } from '../stores/useFilesStore'
import { useRecentsStore } from '../stores/useRecentsStore'
import { useSearchResults } from './useSearchResults'

let db: MemoryWorkspaceStore
let scope: EffectScope

const body = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'text', text }] })

async function addPage(uuid: string, title: string, text = '') {
  await db.createPage({ uuid, type: 'note', title, parentUuid: null, sortKey: uuid, content: body(text), contentVersion: 1, links: [] })
}

function open() {
  scope = effectScope()
  return scope.run(() => useSearchResults())!
}

const uuids = (search: ReturnType<typeof open>) => search.results.value.map((result) => result.uuid)

async function type(search: ReturnType<typeof open>, text: string) {
  search.query.value = text
  await nextTick()
}

beforeEach(async () => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  db = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(db)
  await addPage('a', 'Budget', 'numbers')
  await addPage('b', 'Plans', 'the budget')
  await addPage('c', 'Holiday', 'beach')
  await useFilesStore().load()
})

afterEach(() => {
  scope.stop()
  setActiveWorkspaceStore(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useSearchResults', () => {
  it('lists recent pages before typing, or the first ones when there are none', () => {
    const search = open()
    expect(uuids(search)).toEqual(['a', 'b', 'c'])
    useRecentsStore().recents = ['c', 'gone', 'a']
    expect(uuids(search)).toEqual(['c', 'a'])
  })

  it('matches titles at once and adds what the index finds', async () => {
    const search = open()
    await type(search, 'budget')
    expect(uuids(search)).toEqual(['a'])
    expect(search.upToDate.value).toBe(false)

    await vi.advanceTimersByTimeAsync(200)
    expect(uuids(search)).toEqual(['a', 'b'])
    expect(search.upToDate.value).toBe(true)
  })

  it('lists 50 pages at most', async () => {
    for (let i = 0; i < 60; i++) await addPage(`p${i}`, 'Page', 'beach')
    await useFilesStore().load()
    const search = open()
    await type(search, 'beach')
    await search.search()
    expect(search.results.value).toHaveLength(50)
  })

  it('searches once for quick typing, and drops the answer to an older search', async () => {
    const answers: ((hits: SearchHit[]) => void)[] = []
    const searchPages = vi.spyOn(db, 'searchPages').mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    const search = open()
    await type(search, 'b')
    await type(search, 'be')
    await vi.advanceTimersByTimeAsync(200)
    expect(searchPages.mock.calls.map(([typed]) => typed)).toEqual(['be'])

    await type(search, 'zz')
    await vi.advanceTimersByTimeAsync(200)
    answers[1]([{ uuid: 'c', title: [], snippet: [] }])
    answers[0]([{ uuid: 'b', title: [], snippet: [] }])
    await vi.advanceTimersByTimeAsync(0)
    expect(uuids(search)).toEqual(['c'])
  })

  it('finds what an open editor had not saved yet', async () => {
    const stop = trackPendingEdits(async () => {
      await db.savePageContent('c', { content: body('unsaved words'), contentVersion: 1, links: [] })
    })
    const search = open()
    await type(search, 'unsaved')
    await search.search()
    expect(uuids(search)).toEqual(['c'])
    stop()
  })

  it('still searches titles when a save or the index fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(db, 'searchPages').mockRejectedValue(new Error('damaged'))
    const stop = trackPendingEdits(() => Promise.reject(new Error('disk full')))
    const search = open()
    await type(search, 'budget')
    await search.search()
    expect(uuids(search)).toEqual(['a'])
    expect(search.upToDate.value).toBe(true)
    expect(logged).toHaveBeenCalledTimes(2)
    stop()
  })
})
