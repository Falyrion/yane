import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@/features/pages/persistence', () => ({
  readGraph: vi.fn(async () => null),
  writeGraph: vi.fn(async () => true),
}))

import { readGraph, writeGraph } from '@/features/pages/persistence'
import { useLinksStore } from './useLinksStore'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('loading', () => {
  it('holds what graph.json has', async () => {
    vi.mocked(readGraph).mockResolvedValueOnce({ a: ['b'] })
    const store = useLinksStore()
    await store.load()
    expect(store.links).toEqual({ a: ['b'] })
  })

  it('starts empty without a usable file, and writes nothing for it', async () => {
    const store = useLinksStore()
    await store.setPageLinks('old', ['workspace'])
    vi.mocked(writeGraph).mockClear()

    await store.load()
    expect(store.links).toEqual({})
    expect(writeGraph).not.toHaveBeenCalled()
  })
})

describe('setPageLinks', () => {
  it('updates the links and writes them', async () => {
    const store = useLinksStore()
    await store.setPageLinks('a', ['b'])
    expect(store.links).toEqual({ a: ['b'] })
    expect(writeGraph).toHaveBeenCalledWith({ a: ['b'] })
  })

  it("doesn't write when the page's list is unchanged", async () => {
    const store = useLinksStore()
    await store.setPageLinks('a', ['b', 'c'])
    vi.mocked(writeGraph).mockClear()

    await store.setPageLinks('a', ['c', 'b'])
    expect(writeGraph).not.toHaveBeenCalled()
  })

  it('reports a failed write, and keeps the links for the next one', async () => {
    const store = useLinksStore()
    vi.mocked(writeGraph).mockRejectedValueOnce(new Error('disk full'))
    await expect(store.setPageLinks('a', ['b'])).rejects.toThrow('disk full')
    expect(store.links).toEqual({ a: ['b'] })

    await store.setPageLinks('c', ['d'])
    expect(writeGraph).toHaveBeenLastCalledWith({ a: ['b'], c: ['d'] })
  })
})

describe('removePages', () => {
  it('removes the pages everywhere and writes once', async () => {
    const store = useLinksStore()
    await store.setPageLinks('a', ['b', 'c'])
    await store.setPageLinks('b', ['a'])
    vi.mocked(writeGraph).mockClear()

    await store.removePages(['b'])
    expect(store.links).toEqual({ a: ['c'] })
    expect(writeGraph).toHaveBeenCalledOnce()
  })

  it("doesn't write when no link mentions them", async () => {
    const store = useLinksStore()
    await store.setPageLinks('a', ['b'])
    vi.mocked(writeGraph).mockClear()

    await store.removePages(['z'])
    expect(writeGraph).not.toHaveBeenCalled()
  })
})
