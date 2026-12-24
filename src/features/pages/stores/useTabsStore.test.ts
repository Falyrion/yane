import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

// Stands in for the router and the window's history. Like the real ones, a push adds an
// entry holding only the state it was given, and the hook runs once the route is set.
const nav = vi.hoisted(() => {
  const entries = [{ path: '/', state: {} as Record<string, unknown> }]
  const pos = { at: 0 }
  let hook: (to: object, from: object, failure?: unknown) => void = () => {}
  const routeOf = (path: string) => ({
    path, fullPath: path, query: {}, hash: '',
    params: path.startsWith('/edit-file/') ? { uuid: path.slice('/edit-file/'.length) } : {},
    matched: path === '/nowhere' ? [] : [{}],
  })
  const router = {
    currentRoute: { value: routeOf('/') },
    resolve: routeOf,
    afterEach: (fn: typeof hook) => { hook = fn },
    push: async (to: string | { path: string, state?: Record<string, unknown> }) => {
      const { path, state = {} } = typeof to === 'string' ? { path: to } : to
      entries.splice(pos.at + 1, entries.length, { path, state })
      go(1)
    },
  }
  function go(by: number) {
    pos.at += by
    router.currentRoute.value = routeOf(entries[pos.at].path)
    hook(router.currentRoute.value, {})
  }
  function reset() {
    entries.splice(0, entries.length, { path: '/', state: {} })
    pos.at = 0
    router.currentRoute.value = routeOf('/')
  }
  const history = {
    get state() { return entries[pos.at].state },
    replaceState: (state: Record<string, unknown>) => { entries[pos.at].state = state },
  }
  return { router, history, go, reset }
})

const disk = vi.hoisted(() => ({
  root: 'A' as string | null,
  file: null as { tabs: string[], active: number } | null,
}))

vi.mock('vue-router', () => ({ useRouter: () => nav.router }))
vi.mock('@/features/workspace', () => ({ currentNotesRoot: () => disk.root, onBeforeRootChange: () => () => {} }))
// Reached through the media feature, which pages use for their files. Its index holds
// components this test can't load, and nothing here saves an image.
vi.mock('@/features/settings', () => ({ currentSettings: () => ({}) }))
vi.stubGlobal('window', { history: nav.history })

import { MemoryWorkspaceStore, setActiveWorkspaceStore, settleBackgroundWrites } from '@/features/storage'
import { useFilesStore } from './useFilesStore'
import { pageOfPath, useTabsStore } from './useTabsStore'

const page = (uuid: string) => `/edit-file/${uuid}`

function setup(...uuids: string[]) {
  useFilesStore().pages = uuids.map((uuid) => ({ uuid, type: 'note', title: uuid }))
  return useTabsStore()
}

const paths = (store: ReturnType<typeof useTabsStore>) => store.tabs.map((tab) => tab.path)

// Stands in for the workspace store: what load() reads is disk.file, and every save is
// kept in order.
let saves: unknown[] = []

async function settled() {
  await nextTick()
  await settleBackgroundWrites()
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
  nav.reset()
  disk.root = 'A'
  disk.file = null
  saves = []
  const db = new MemoryWorkspaceStore()
  db.loadLocalState = async (key) => (key === 'tabs' ? disk.file : null)
  db.saveLocalState = async (key, value) => { if (key === 'tabs') saves.push(value) }
  setActiveWorkspaceStore(db)
})

describe('following the route', () => {
  it('opens a page in the active tab', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    await nav.router.push(page('b'))
    expect(paths(store)).toEqual([page('b')])
  })

  it('leaves the tabs alone on the welcome page', async () => {
    const store = setup('a')
    await nav.router.push(page('a'))
    await nav.router.push('/welcome')
    expect(paths(store)).toEqual([page('a')])
  })

  it('goes back to the tab a page was shown in', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    const first = store.activeId
    await store.openPage('b')
    expect(store.activeId).not.toBe(first)

    nav.go(-1)
    expect(store.activeId).toBe(first)
    expect(paths(store)).toEqual([page('a'), page('b')])
  })

  it('switches to the tab that has the page open', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    const first = store.activeId
    await store.openPage('b')

    await nav.router.push(page('a'))
    expect(store.activeId).toBe(first)
    expect(paths(store)).toEqual([page('a'), page('b')])
  })

  it('goes back to the tab a page is open in now', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    await nav.router.push(page('b'))
    await store.openPage('a')
    const second = store.activeId

    // The first entry was page a in the first tab, which shows page b since.
    nav.go(-2)
    expect(store.activeId).toBe(second)
    expect(paths(store)).toEqual([page('b'), page('a')])
  })

  it('opens a closed tab again when going back to it', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    await store.openPage('b')
    await store.close(store.activeId)
    expect(paths(store)).toEqual([page('a')])

    nav.go(-1)
    expect(paths(store)).toEqual([page('a'), page('b')])
    expect(store.activeTab.path).toBe(page('b'))
  })
})

describe('opening and closing', () => {
  it('opens next to the active tab, in the background when asked', async () => {
    const store = setup('a', 'b', 'c')
    await nav.router.push(page('a'))
    await store.openPage('c', { background: true })
    await store.openPage('b', { background: true })
    expect(paths(store)).toEqual([page('a'), page('b'), page('c')])
    expect(store.activeTab.path).toBe(page('a'))
  })

  it('switches between two tabs with the same view', async () => {
    const store = setup()
    const first = store.activeId
    await store.open()
    expect(store.activeId).not.toBe(first)
    await store.activate(first)
    expect(store.activeId).toBe(first)
    expect(paths(store)).toEqual(['/', '/'])
  })

  it('shows a page that is open already in its tab, also when asked for the background', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    const first = store.activeId
    await store.openPage('b')
    await store.openPage('a', { background: true })
    expect(store.activeId).toBe(first)
    expect(paths(store)).toEqual([page('a'), page('b')])
  })

  it('shows the next tab after closing the active one, or the previous at the end', async () => {
    const store = setup('a', 'b', 'c')
    await nav.router.push(page('a'))
    await store.openPage('b')
    await store.openPage('c')
    await store.step(-1)
    await store.close(store.activeId)
    expect(store.activeTab.path).toBe(page('c'))
    await store.close(store.activeId)
    expect(store.activeTab.path).toBe(page('a'))
    expect(nav.router.currentRoute.value.path).toBe(page('a'))
  })

  it('keeps the last tab, on the home page', async () => {
    const store = setup('a')
    await nav.router.push(page('a'))
    await store.close(store.activeId)
    expect(paths(store)).toEqual(['/'])
  })

  it('goes around at the ends', async () => {
    const store = setup('a', 'b')
    await nav.router.push(page('a'))
    await store.openPage('b')
    await store.step(1)
    expect(store.activeTab.path).toBe(page('a'))
    await store.step(-1)
    expect(store.activeTab.path).toBe(page('b'))
  })
})

describe('moving', () => {
  it('puts a tab at another place, with the same one active', async () => {
    const store = setup('a', 'b', 'c')
    await nav.router.push(page('a'))
    await store.openPage('b')
    await store.openPage('c')
    const active = store.activeId

    store.move(store.tabs[0].id, 2)
    expect(paths(store)).toEqual([page('b'), page('c'), page('a')])
    store.move(active, 0)
    expect(paths(store)).toEqual([page('c'), page('b'), page('a')])
    expect(store.activeId).toBe(active)
  })

  it('saves the new order', async () => {
    disk.file = { tabs: [page('a'), page('b')], active: 0 }
    const store = setup('a', 'b')
    await store.load()
    store.move(store.tabs[0].id, 1)
    await settled()
    expect(saves.at(-1)).toEqual({ tabs: [page('b'), page('a')], active: 1 })
  })
})

describe('deleted pages', () => {
  it('closes their tabs and shows the nearest one that stays', async () => {
    const store = setup('a', 'b', 'c')
    await nav.router.push(page('a'))
    await store.openPage('b')
    await store.openPage('c')
    await store.closePages((uuid) => uuid !== 'a')
    expect(paths(store)).toEqual([page('a')])
    expect(nav.router.currentRoute.value.path).toBe(page('a'))
  })

  it('goes home when no tab stays', async () => {
    const store = setup('a')
    await nav.router.push(page('a'))
    await store.closePages(() => true)
    expect(paths(store)).toEqual(['/'])
  })
})

describe('kept views', () => {
  it('gives a view back once, and only for the page it belongs to', () => {
    const store = setup('a')
    const id = store.activeId
    store.keepView(id, 'a', 'position')
    expect(store.takeView(id, 'a')).toBe('position')
    expect(store.takeView(id, 'a')).toBeNull()

    store.keepView(id, 'a', 'position')
    expect(store.takeView(id, 'b')).toBeNull()
    expect(store.takeView(id, 'a')).toBeNull()
  })

  it('keeps nothing for a closed tab', () => {
    const store = setup('a')
    store.keepView('gone', 'a', 'position')
    expect(store.takeView('gone', 'a')).toBeNull()
  })
})

describe('loading and saving', () => {
  it('brings the tabs back, without those of missing pages', async () => {
    disk.file = { tabs: [page('gone'), page('a'), '/graph', '/nowhere'], active: 2 }
    const store = setup('a')
    await store.load()
    expect(paths(store)).toEqual([page('a'), '/graph'])
    expect(store.activeTab.path).toBe('/graph')
    expect(store.restored).toBe(true)
  })

  it('brings a page that was saved twice back once', async () => {
    disk.file = { tabs: ['/', page('a'), '/', page('a')], active: 3 }
    const store = setup('a')
    await store.load()
    expect(paths(store)).toEqual(['/', page('a'), '/'])
    expect(store.activeTab.path).toBe(page('a'))
  })

  it('starts with a single tab when nothing was saved', async () => {
    const store = setup('a')
    await store.load()
    expect(paths(store)).toEqual(['/'])
    expect(store.restored).toBe(false)
  })

  it.each([
    ['not an object', ['/']],
    ['tabs that are not routes', { tabs: ['graph'], active: 0 }],
    ['no tabs', { active: 0 }],
  ])('starts with a single tab when the saved value is %s', async (_, value) => {
    disk.file = value as never
    const store = setup('a')
    await store.load()
    expect(paths(store)).toEqual(['/'])
    expect(store.restored).toBe(false)
  })

  it('starts with a single tab when the saved tabs can\'t be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const store = setup('a')
    const { activeWorkspaceStore } = await import('@/features/storage')
    activeWorkspaceStore().loadLocalState = async () => { throw new Error('locked') }
    await store.load()
    expect(paths(store)).toEqual(['/'])
  })

  it('saves changes, but not what it just loaded', async () => {
    disk.file = { tabs: [page('a')], active: 0 }
    const store = setup('a', 'b')
    await store.load()
    await settled()
    expect(saves).toEqual([])

    await store.openPage('b')
    await settled()
    expect(saves.at(-1)).toEqual({ tabs: [page('a'), page('b')], active: 1 })
  })

  it('never saves into another workspace', async () => {
    const store = setup('a')
    await store.load()
    disk.root = 'B'
    await store.openPage('a')
    await settled()
    expect(saves).toEqual([])
  })
})

it('reads the page from a route', () => {
  expect(pageOfPath('/edit-file/abc?x=1')).toBe('abc')
  expect(pageOfPath('/graph')).toBeNull()
})
