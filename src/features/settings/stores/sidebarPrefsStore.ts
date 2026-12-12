import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadSettings, persistSettings } from '../settingsState'
import { DEFAULT_SETTINGS } from '../model/types'

// Sidebar preferences: whether the sidebar is folded into the narrow rail (see
// Sidebar.vue), and whether its "Favourites", "Recents" and "Pages" sections are
// collapsed to their titles. Persisted in settings.json through the shared settings snapshot
// (see settingsState), so they are kept per workspace and survive a restart.
export const useSidebarPrefsStore = defineStore('sidebarPrefs', () => {
  const collapsed = ref<boolean>(DEFAULT_SETTINGS.sidebarCollapsed)
  const favouritesCollapsed = ref<boolean>(DEFAULT_SETTINGS.sidebarFavouritesCollapsed)
  const recentsCollapsed = ref<boolean>(DEFAULT_SETTINGS.sidebarRecentsCollapsed)
  const pagesCollapsed = ref<boolean>(DEFAULT_SETTINGS.sidebarPagesCollapsed)

  // Hydrate from disk at startup (App.vue). Missing/unreadable settings leave the default.
  async function load() {
    const settings = await loadSettings()
    collapsed.value = settings.sidebarCollapsed
    favouritesCollapsed.value = settings.sidebarFavouritesCollapsed
    recentsCollapsed.value = settings.sidebarRecentsCollapsed
    pagesCollapsed.value = settings.sidebarPagesCollapsed
  }

  function setCollapsed(value: boolean) {
    collapsed.value = value
    void persistSettings({ sidebarCollapsed: value })
  }

  function toggleCollapsed() {
    setCollapsed(!collapsed.value)
  }

  function toggleFavouritesCollapsed() {
    favouritesCollapsed.value = !favouritesCollapsed.value
    void persistSettings({ sidebarFavouritesCollapsed: favouritesCollapsed.value })
  }

  function toggleRecentsCollapsed() {
    recentsCollapsed.value = !recentsCollapsed.value
    void persistSettings({ sidebarRecentsCollapsed: recentsCollapsed.value })
  }

  function togglePagesCollapsed() {
    pagesCollapsed.value = !pagesCollapsed.value
    void persistSettings({ sidebarPagesCollapsed: pagesCollapsed.value })
  }

  return {
    collapsed,
    favouritesCollapsed,
    recentsCollapsed,
    pagesCollapsed,
    load,
    setCollapsed,
    toggleCollapsed,
    toggleFavouritesCollapsed,
    toggleRecentsCollapsed,
    togglePagesCollapsed,
  }
})
