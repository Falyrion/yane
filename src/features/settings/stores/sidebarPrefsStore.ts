import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadSettings, persistSettings } from '../settingsState'
import { DEFAULT_SETTINGS } from '../model/types'

// Sidebar preferences. Currently one toggle: whether the sidebar is folded into
// the narrow rail (see Sidebar.vue). Persisted in settings.json through the shared
// settings snapshot (see settingsState), so it is kept per workspace and survives
// a restart.
export const useSidebarPrefsStore = defineStore('sidebarPrefs', () => {
  const collapsed = ref<boolean>(DEFAULT_SETTINGS.sidebarCollapsed)

  // Hydrate from disk at startup (App.vue). Missing/unreadable settings leave the default.
  async function load() {
    const settings = await loadSettings()
    collapsed.value = settings.sidebarCollapsed
  }

  function setCollapsed(value: boolean) {
    collapsed.value = value
    void persistSettings({ sidebarCollapsed: value })
  }

  function toggleCollapsed() {
    setCollapsed(!collapsed.value)
  }

  return { collapsed, load, setCollapsed, toggleCollapsed }
})
