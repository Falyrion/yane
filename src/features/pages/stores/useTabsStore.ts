// ------------------------------------------------------------------------------
// The open tabs, shown in the title bar (see TabStrip.vue and TabList.vue).
//
// A tab is only a remembered route: one view is on screen at a time, and switching
// tabs goes to the other tab's route, just as a click in the sidebar would. The active
// tab follows the route, so anything that navigates (the sidebar, search, a page
// reference) opens in the active tab without knowing about tabs. A page is only ever open
// in one tab, so going to one that is open in another tab switches to that tab. Other
// views, such as the home page, can be open in several.
//
// Each entry of the window's history is stamped with the tab it was shown in, so going
// back also goes back to that tab instead of putting its page into the active one.
//
// A view can leave what it was showing with its tab (see keepView), to pick up where it
// left off. That lasts until the app closes; the tabs themselves are saved per workspace,
// as state of this device ('tabs' in the workspace store's local state).
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { activeWorkspaceStore, writeInBackground, type JsonValue } from '@/features/storage'
import { currentNotesRoot } from '@/features/workspace'
import { useFilesStore } from './useFilesStore'

export interface Tab {
  id: string
  path: string // the route it shows, e.g. /edit-file/<uuid> or /graph
}

const HOME = '/'
// Outside the workspace, so never shown in a tab.
const WELCOME = '/welcome'

// The page a route opens, or null for any other view.
export function pageOfPath(path: string): string | null {
  return /^\/edit-file\/([^/?#]+)/.exec(path)?.[1] ?? null
}

function makeTab(path: string): Tab {
  return { id: crypto.randomUUID(), path }
}

// The open tabs as saved: the route each one shows, in order, and which one is active.
// A type rather than an interface, so it is a JsonValue.
type SavedTabs = {
  tabs: string[]
  active: number
}

const TABS_KEY = 'tabs'

// The saved tabs, or null when the value isn't a list of routes.
function parseSavedTabs(value: JsonValue | null): SavedTabs | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const { tabs, active } = value
  if (!Array.isArray(tabs) || !tabs.every((path) => typeof path === 'string' && path.startsWith('/'))) return null
  return { tabs: tabs as string[], active: typeof active === 'number' ? active : 0 }
}

export const useTabsStore = defineStore('tabs', () => {
  const router = useRouter()
  const filesStore = useFilesStore()

  // Never empty: closing the last tab leaves one on the home page.
  const tabs = ref<Tab[]>([makeTab(HOME)])
  const activeId = ref(tabs.value[0].id)
  const activeTab = computed(() => tabs.value.find((tab) => tab.id === activeId.value) ?? tabs.value[0])

  // ----------------------------------------------------------------------------
  // Following the route
  // ----------------------------------------------------------------------------

  // Marks the current history entry as shown in the active tab.
  function stampHistory() {
    window.history.replaceState({ ...window.history.state, tabId: activeId.value }, '')
  }

  // The tab that has the page at `path` open. None for another view.
  function tabWithPage(path: string): Tab | undefined {
    const page = pageOfPath(path)
    return page === null ? undefined : tabs.value.find((tab) => pageOfPath(tab.path) === page)
  }

  // The route is now `path`: in the tab that has this page open, or else in the tab
  // `tabId`, or in the active one without it. Sets both at once, so a view never sees the
  // new tab with the old page or the reverse. Going back to a tab that was closed opens it
  // again.
  function follow(path: string, tabId?: string) {
    let tab = tabWithPage(path) ?? (tabId === undefined ? activeTab.value : tabs.value.find((t) => t.id === tabId))
    if (!tab) {
      tab = makeTab(path)
      insertAfterActive(tab)
    }
    activeId.value = tab.id
    tabs.value.find((t) => t.id === activeId.value)!.path = path
  }

  router.afterEach((to, _from, failure) => {
    if (failure || to.path === WELCOME) return
    follow(to.fullPath, window.history.state?.tabId)
    stampHistory()
  })

  // ----------------------------------------------------------------------------
  // Opening, switching and closing
  // ----------------------------------------------------------------------------

  function insertAfterActive(tab: Tab) {
    const at = tabs.value.findIndex((t) => t.id === activeId.value)
    tabs.value.splice(at + 1, 0, tab)
  }

  // Shows a tab. `activeId` changes along with the route (see follow). Forced, as two
  // tabs can show the same view, which the router would take for no change at all.
  async function activate(id: string) {
    const tab = tabs.value.find((t) => t.id === id)
    if (!tab || id === activeId.value) return
    const { path, query, hash } = router.resolve(tab.path)
    await router.push({ path, query, hash, state: { tabId: id }, force: true })
  }

  // Opens a route in a new tab next to the active one, and switches to it unless it's
  // opened in the `background`. A page that has a tab already is shown there instead.
  async function open(path: string = HOME, { background = false } = {}) {
    if (tabWithPage(path)) {
      await router.push(path)
      return
    }

    const tab = makeTab(path)
    insertAfterActive(tab)
    if (!background) await activate(tab.id)
  }

  function openPage(uuid: string, options?: { background?: boolean }) {
    return open(`/edit-file/${uuid}`, options)
  }

  // Closing the active tab shows the one after it, or before it when it was the last.
  // The only tab goes to the home page instead.
  async function close(id: string) {
    const index = tabs.value.findIndex((tab) => tab.id === id)
    if (index === -1) return
    if (tabs.value.length === 1) {
      await router.push(HOME)
      return
    }

    if (id === activeId.value) await activate((tabs.value[index + 1] ?? tabs.value[index - 1]).id)
    removeTabs((tab) => tab.id === id)
  }

  // Puts a tab at another place in the strip.
  function move(id: string, to: number) {
    const from = tabs.value.findIndex((tab) => tab.id === id)
    if (from !== -1) tabs.value.splice(to, 0, ...tabs.value.splice(from, 1))
  }

  // Closes the tabs of deleted pages. When the page on screen is one of them, this moves
  // on to the nearest tab that stays, or to the home page.
  async function closePages(isDeleted: (uuid: string) => boolean) {
    const shown = router.currentRoute.value.params.uuid
    const stays = (tab: Tab) => {
      const page = pageOfPath(tab.path)
      return page === null || !isDeleted(page)
    }

    if (typeof shown === 'string' && isDeleted(shown)) {
      const at = tabs.value.findIndex((tab) => tab.id === activeId.value)
      const others = [...tabs.value.slice(at + 1), ...tabs.value.slice(0, at).reverse()]
      const next = others.find(stays)
      if (next) await activate(next.id)
      else await router.push(HOME)
    }
    removeTabs((tab) => !stays(tab))
  }

  // Never removes the active tab: callers move on from it first.
  function removeTabs(shouldRemove: (tab: Tab) => boolean) {
    tabs.value = tabs.value.filter((tab) => {
      if (tab.id === activeId.value || !shouldRemove(tab)) return true
      views.delete(tab.id)
      return false
    })
  }

  // Switches to the next tab (1) or the previous one (-1), going around at the ends.
  async function step(by: 1 | -1) {
    const count = tabs.value.length
    const at = tabs.value.findIndex((tab) => tab.id === activeId.value)
    await activate(tabs.value[(at + by + count) % count].id)
  }

  // ----------------------------------------------------------------------------
  // What a tab was showing
  // ----------------------------------------------------------------------------
  // Opaque here: each editor keeps what it needs, such as a note's scroll position and
  // caret. Kept with the page it belongs to, as the tab may show another one by the
  // time it's asked for. Asking takes it, so it's only ever used for one return.

  const views = new Map<string, { uuid: string, view: unknown }>()

  function keepView(tabId: string, uuid: string, view: unknown) {
    if (tabs.value.some((tab) => tab.id === tabId)) views.set(tabId, { uuid, view })
  }

  function takeView(tabId: string, uuid: string): unknown {
    const kept = views.get(tabId)
    views.delete(tabId)
    return kept?.uuid === uuid ? kept.view : null
  }

  // ----------------------------------------------------------------------------
  // Loading and saving
  // ----------------------------------------------------------------------------

  // The workspace the tabs were loaded from (null in the browser demo), undefined before
  // the first load. While a switch is under way the active workspace is already the next
  // one, and saving then would put these tabs into it.
  let loadedRoot: string | null | undefined
  let saved = ''

  // Whether the workspace had tabs to bring back.
  const restored = ref(false)

  // Whether a tab can show `path`: a page that exists, or another view of the app.
  function isAvailable(path: string): boolean {
    const page = pageOfPath(path)
    if (page !== null) return filesStore.findPage(page) !== null
    const route = router.resolve(path)
    return route.matched.length > 0 && route.path !== WELCOME
  }

  const snapshot = (): SavedTabs => ({
    tabs: tabs.value.map((tab) => tab.path),
    active: tabs.value.findIndex((tab) => tab.id === activeId.value),
  })

  // Called at startup and whenever the workspace changes, once its page tree is there
  // (see App.vue). It doesn't navigate: the app goes to the active tab's route next.
  async function load() {
    const root = currentNotesRoot()
    let file: SavedTabs | null = null
    try {
      file = parseSavedTabs(await activeWorkspaceStore().loadLocalState(TABS_KEY))
    } catch (err) {
      console.error('[tabs] failed to load:', err)
    }
    // Switched again while reading: the load for that workspace fills the tabs.
    if (currentNotesRoot() !== root) return

    const kept = (file?.tabs ?? []).map((path, i) => ({ tab: makeTab(path), active: i === file?.active }))
      .filter(({ tab }) => isAvailable(tab.path))
    restored.value = kept.length > 0

    if (kept.length > 0) {
      const shown = (kept.find(({ active }) => active) ?? kept[0]).tab
      tabs.value = kept.map(({ tab }) => tab)
      // Tabs saved before pages were limited to one tab can hold a page twice.
      tabs.value = tabs.value.filter((tab) => (tabWithPage(tab.path) ?? tab).id === tab.id)
      activeId.value = (tabWithPage(shown.path) ?? shown).id
    } else {
      const current = router.currentRoute.value.fullPath
      tabs.value = [makeTab(isAvailable(current) ? current : HOME)]
      activeId.value = tabs.value[0].id
    }
    views.clear()
    loadedRoot = root
    saved = JSON.stringify(snapshot())
    stampHistory()
  }

  // Saved without waiting, and only when they changed.
  watch([tabs, activeId], () => {
    if (currentNotesRoot() !== loadedRoot) return
    const next = snapshot()
    const text = JSON.stringify(next)
    if (text === saved) return
    saved = text
    writeInBackground('tabs', (store) => store.saveLocalState(TABS_KEY, next))
  }, { deep: true })

  return {
    tabs,
    activeId,
    activeTab,
    restored,
    load,
    follow,
    activate,
    open,
    openPage,
    close,
    move,
    closePages,
    step,
    keepView,
    takeView,
  }
})
