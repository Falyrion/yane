import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadSettings, persistSettings } from '../settingsState'
import { DEFAULT_SETTINGS } from '../model/types'

// Graph view preferences. Currently one toggle: whether lines show which way they point.
// Saved in the workspace's settings through the shared settings snapshot (see settingsState).
export const useGraphPrefsStore = defineStore('graphPrefs', () => {
  const showArrows = ref<boolean>(DEFAULT_SETTINGS.graphArrows)

  // Loaded at startup and on every workspace switch (App.vue). An unsaved or unreadable
  // setting leaves the default.
  async function load() {
    const settings = await loadSettings()
    showArrows.value = settings.graphArrows
  }

  function setShowArrows(value: boolean) {
    showArrows.value = value
    persistSettings({ graphArrows: value })
  }

  return { showArrows, load, setShowArrows }
})
