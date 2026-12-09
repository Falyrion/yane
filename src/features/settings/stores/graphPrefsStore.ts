import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadSettings, persistSettings } from '../settingsState'
import { DEFAULT_SETTINGS } from '../model/types'

// Graph view preferences. Currently one toggle: whether lines show which way they point.
// Persisted in settings.json through the shared settings snapshot (see settingsState).
export const useGraphPrefsStore = defineStore('graphPrefs', () => {
  const showArrows = ref<boolean>(DEFAULT_SETTINGS.graphArrows)

  // Hydrate from disk at startup (App.vue). Missing/unreadable settings leave the default.
  async function load() {
    const settings = await loadSettings()
    showArrows.value = settings.graphArrows
  }

  function setShowArrows(value: boolean) {
    showArrows.value = value
    void persistSettings({ graphArrows: value })
  }

  return { showArrows, load, setShowArrows }
})
