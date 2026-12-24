import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { EffectScope } from 'vue'
import type { PageLoadResult } from '@/features/pages/model/pageFile'
import { createMeta } from '@/features/pages/model/pageFile'

vi.mock('@/shared/platform', () => ({ isTauri: () => false }))
vi.mock('@/features/workspace', () => ({
  currentNotesRoot: () => 'root',
  onBeforeRootChange: () => () => {},
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({}) }))
// Making a page from a template reaches the media feature, whose index holds components.
vi.mock('@/features/pages/persistence/pageBundle', () => ({ importBundle: vi.fn() }))
vi.mock('@/features/pages/persistence/pageContent', () => ({
  loadPage: vi.fn(),
  savePageContent: vi.fn(async () => true),
}))

import { loadPage, savePageContent } from '@/features/pages/persistence/pageContent'
import { useFilesStore } from '../stores/useFilesStore'
import { useLinksStore } from '../stores/useLinksStore'
import { useContentFile } from './useContentFile'

const OK: PageLoadResult = { status: 'ok', meta: createMeta('note'), content: '{"page":"A"}' }

// What a save of `content` carries, whatever its links.
const saved = (content: string) => expect.objectContaining({ content, contentVersion: 1 })

// Runs the composable for `uuid`, waiting until its first load has settled.
async function open(uuid = ref('A')) {
  const onLoad = vi.fn()
  const onLeave = vi.fn()
  scope = effectScope()
  const file = scope.run(() =>
    useContentFile(() => uuid.value, {
      type: 'note',
      emptyContent: '{"empty":true}',
      isValidContent: () => true,
      onLoad,
      onLeave,
    }),
  )!
  await vi.waitFor(() => expect(file.loading.value).toBe(false))
  return { file, uuid, onLoad, onLeave }
}

async function switchTo(uuid: { value: string }, file: { loading: { value: boolean } }, id: string) {
  uuid.value = id
  await nextTick()
  await vi.waitFor(() => expect(file.loading.value).toBe(false))
}

let scope: EffectScope

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(loadPage).mockReset()
  vi.mocked(savePageContent).mockClear()
})

afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useContentFile after a successful load', () => {
  beforeEach(() => vi.mocked(loadPage).mockResolvedValue(OK))

  it('exposes the content and meta and fires onLoad', async () => {
    const { file, onLoad } = await open()
    expect(file.content.value).toBe('{"page":"A"}')
    expect(file.meta.value).toEqual(createMeta('note'))
    expect(file.loadError.value).toBeNull()
    expect(onLoad).toHaveBeenCalledWith('A', '{"page":"A"}', createMeta('note'))
  })

  it('opens the page with its node in the tree, which says whether it exists and its type', async () => {
    const node = { uuid: 'A', type: 'note' as const, title: 'A' }
    useFilesStore().pages.push(node)
    await open()
    expect(loadPage).toHaveBeenCalledWith('A', node, 'note', expect.anything())
  })

  it("doesn't save a page that wasn't edited", async () => {
    const { file } = await open()
    await file.flush()
    expect(savePageContent).not.toHaveBeenCalled()
  })

  it('saves an edit to the open page', async () => {
    const { file } = await open()
    file.content.value = '{"page":"A","edited":true}'
    await file.flush()
    expect(savePageContent).toHaveBeenCalledWith('A', saved('{"page":"A","edited":true}'))
  })

  it('saves pending edits to the old page and fires onLeave when switching', async () => {
    const { file, uuid, onLeave } = await open()
    file.content.value = '{"page":"A","edited":true}'
    await switchTo(uuid, file, 'B')
    expect(savePageContent).toHaveBeenCalledWith('A', saved('{"page":"A","edited":true}'))
    expect(onLeave).toHaveBeenCalledWith('A', '{"page":"A","edited":true}')
  })
})

describe('useContentFile with a serialize option', () => {
  beforeEach(() => vi.mocked(loadPage).mockResolvedValue(OK))

  function openLazy(uuid = ref('A')) {
    const serialize = vi.fn(() => '{"built":"at save time"}')
    scope = effectScope()
    const file = scope.run(() =>
      useContentFile(() => uuid.value, {
        type: 'whiteboard',
        emptyContent: '{"empty":true}',
        isValidContent: () => true,
        serialize,
      }),
    )!
    return { file, uuid, serialize }
  }

  it("doesn't serialize or save a page with no edits", async () => {
    const { file, serialize } = openLazy()
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    await file.flush()
    expect(serialize).not.toHaveBeenCalled()
    expect(savePageContent).not.toHaveBeenCalled()
  })

  it('builds the text once per save, only when saving', async () => {
    const { file, serialize } = openLazy()
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    file.markDirty()
    file.markDirty()
    expect(serialize).not.toHaveBeenCalled()
    await file.flush()
    expect(serialize).toHaveBeenCalledTimes(1)
    expect(savePageContent).toHaveBeenCalledWith('A', saved('{"built":"at save time"}'))
    await file.flush()
    expect(serialize).toHaveBeenCalledTimes(1)
    expect(savePageContent).toHaveBeenCalledTimes(1)
  })

  it('saves to the old page when switching', async () => {
    const { file, uuid } = openLazy()
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    file.markDirty()
    await switchTo(uuid, file, 'B')
    expect(savePageContent).toHaveBeenCalledWith('A', saved('{"built":"at save time"}'))
    expect(savePageContent).toHaveBeenCalledTimes(1)
  })

  it('ignores an edit made while the next page is loading', async () => {
    const { file, uuid, serialize } = openLazy()
    await vi.waitFor(() => expect(file.loading.value).toBe(false))

    let finishLoad: (result: PageLoadResult) => void = () => {}
    vi.mocked(loadPage).mockReturnValueOnce(new Promise((resolve) => { finishLoad = resolve }))
    uuid.value = 'B'
    await vi.waitFor(() => expect(loadPage).toHaveBeenCalledWith('B', null, 'whiteboard', expect.anything()))

    file.markDirty()
    finishLoad(OK)
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    await file.flush()
    expect(serialize).not.toHaveBeenCalled()
    expect(savePageContent).not.toHaveBeenCalled()
  })

  it('ignores an edit on a page that failed to load', async () => {
    vi.mocked(loadPage).mockResolvedValue({ status: 'corrupt' })
    const { file, serialize } = openLazy()
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    file.markDirty()
    await file.flush()
    expect(serialize).not.toHaveBeenCalled()
    expect(savePageContent).not.toHaveBeenCalled()
  })
})

describe('useContentFile with a collectLinks option', () => {
  beforeEach(() => {
    vi.mocked(loadPage).mockResolvedValue(OK)
    useFilesStore().pages.push(
      { uuid: 'A', type: 'note', title: 'A' },
      { uuid: 'B', type: 'note', title: 'B' },
      { uuid: 'C', type: 'note', title: 'C' },
    )
  })

  async function openWithLinks(collectLinks: (content: string) => Iterable<string>, uuid = ref('A')) {
    scope = effectScope()
    const file = scope.run(() =>
      useContentFile(() => uuid.value, {
        type: 'note',
        emptyContent: '{"empty":true}',
        isValidContent: () => true,
        collectLinks,
      }),
    )!
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    return { file, uuid }
  }

  it('saves the links with the content, and records those that are pages', async () => {
    const collectLinks = vi.fn(() => new Set(['B', 'C', 'gone']))
    const { file } = await openWithLinks(collectLinks)

    file.content.value = '{"edited":true}'
    await file.flush()

    expect(collectLinks).toHaveBeenCalledWith('{"edited":true}')
    expect(savePageContent).toHaveBeenCalledWith('A', { content: '{"edited":true}', contentVersion: 1, links: ['B', 'C', 'gone'] })
    expect(useLinksStore().links).toEqual({ A: ['B', 'C'] })
  })

  it("doesn't collect anything when there's nothing to save", async () => {
    const collectLinks = vi.fn(() => ['B'])
    const { file } = await openWithLinks(collectLinks)

    await file.flush()

    expect(collectLinks).not.toHaveBeenCalled()
    expect(savePageContent).not.toHaveBeenCalled()
  })

  it('collects before saving, as an editor may have closed by the time the save ends', async () => {
    const calls: string[] = []
    const { file } = await openWithLinks(() => {
      calls.push('collect')
      return []
    })
    vi.mocked(savePageContent).mockImplementationOnce(async () => {
      calls.push('save')
      return true
    })

    file.content.value = '{"edited":true}'
    await file.flush()

    expect(calls).toEqual(['collect', 'save'])
  })

  it('records the links under the page they came from when switching', async () => {
    const { file, uuid } = await openWithLinks(() => ['C'])

    file.content.value = '{"edited":true}'
    await switchTo(uuid, file, 'B')

    expect(useLinksStore().links).toEqual({ A: ['C'] })
  })

  it("doesn't record links when the save fails", async () => {
    const { file } = await openWithLinks(() => ['B'])
    vi.mocked(savePageContent).mockRejectedValueOnce(new Error('disk full'))

    file.content.value = '{"edited":true}'
    await expect(file.flush()).rejects.toThrow('disk full')

    expect(useLinksStore().links).toEqual({})
  })

  it("doesn't record links, or take the content as saved, once the page is gone", async () => {
    const { file } = await openWithLinks(() => ['B'])
    vi.mocked(savePageContent).mockResolvedValueOnce(false)

    file.content.value = '{"edited":true}'
    await file.flush()
    expect(useLinksStore().links).toEqual({})

    await file.flush()
    expect(savePageContent, 'tried again: nothing counts as saved').toHaveBeenCalledTimes(2)
  })

  it('still saves when collecting fails, keeping the links as they were', async () => {
    useLinksStore().recordPageLinks('A', ['B'])
    const { file } = await openWithLinks(() => { throw new Error('damaged') })

    file.content.value = '{"edited":true}'
    await file.flush()

    expect(savePageContent).toHaveBeenCalledWith('A', expect.objectContaining({ content: '{"edited":true}', links: ['B'] }))
    expect(useLinksStore().links).toEqual({ A: ['B'] })
  })

  it("doesn't touch the links of a page that failed to load", async () => {
    vi.mocked(loadPage).mockResolvedValue({ status: 'corrupt' })
    const collectLinks = vi.fn(() => ['B'])
    const { file } = await openWithLinks(collectLinks)

    file.content.value = '{"typed":"over it"}'
    await file.flush()

    expect(collectLinks).not.toHaveBeenCalled()
    expect(savePageContent).not.toHaveBeenCalled()
  })
})

describe('useContentFile with an async onLoad', () => {
  it('stays loading until it resolves', async () => {
    vi.mocked(loadPage).mockResolvedValue(OK)
    let finishOpening = () => {}
    const onLoad = vi.fn(() => new Promise<void>((resolve) => { finishOpening = resolve }))
    scope = effectScope()
    const file = scope.run(() =>
      useContentFile(() => 'A', { type: 'whiteboard', emptyContent: '{}', isValidContent: () => true, onLoad }),
    )!

    await vi.waitFor(() => expect(onLoad).toHaveBeenCalled())
    await nextTick()
    expect(file.loading.value).toBe(true)

    finishOpening()
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
  })
})

describe.each(['missing', 'corrupt', 'wrong-type', 'unreadable'] as const)('useContentFile after a %s load', (status) => {
  beforeEach(() => vi.mocked(loadPage).mockResolvedValue({ status }))

  it('reports the failure and never fires onLoad', async () => {
    const { file, onLoad } = await open()
    expect(file.loadError.value).toBe(status)
    expect(file.meta.value).toBeNull()
    expect(file.content.value).toBe('{"empty":true}')
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('never saves, even if the content changes', async () => {
    const { file } = await open()
    file.content.value = '{"typed":"over it"}'
    await file.flush()
    expect(savePageContent).not.toHaveBeenCalled()
  })

  it('never fires onLeave when switching away', async () => {
    const { file, uuid, onLeave } = await open()
    vi.mocked(loadPage).mockResolvedValue(OK)
    await switchTo(uuid, file, 'B')
    expect(onLeave).not.toHaveBeenCalled()
    expect(file.loadError.value).toBeNull()
  })

  it('recovers when a retry succeeds', async () => {
    const { file, onLoad } = await open()
    vi.mocked(loadPage).mockResolvedValue(OK)
    await file.retryLoad()
    expect(file.loadError.value).toBeNull()
    expect(file.content.value).toBe('{"page":"A"}')
    expect(onLoad).toHaveBeenCalledTimes(1)

    file.content.value = '{"page":"A","edited":true}'
    await file.flush()
    expect(savePageContent).toHaveBeenCalledWith('A', saved('{"page":"A","edited":true}'))
  })
})

describe('useContentFile while a load is running', () => {
  it("doesn't save the old page's edits into the page being opened", async () => {
    vi.mocked(loadPage).mockResolvedValueOnce(OK)
    const { file, uuid } = await open()

    let finishLoad!: (result: PageLoadResult) => void
    vi.mocked(loadPage).mockReturnValueOnce(new Promise((resolve) => { finishLoad = resolve }))
    uuid.value = 'B'
    await vi.waitFor(() => expect(loadPage).toHaveBeenCalledTimes(2))

    file.content.value = '{"typed":"during the load"}'
    await file.flush()
    expect(savePageContent).not.toHaveBeenCalled()

    finishLoad({ status: 'ok', meta: createMeta('note'), content: '{"page":"B"}' })
    await vi.waitFor(() => expect(file.loading.value).toBe(false))
    expect(file.content.value).toBe('{"page":"B"}')
  })
})
