import { defineStore } from 'pinia'
import { ref } from 'vue'
import { loadSettings, persistSettings } from '../settingsState'
import { DEFAULT_SETTINGS } from '../model/types'

// Image-import preferences. Currently one toggle: whether imported images are
// optimized on save (scaled so the longest edge is ≤ 2K and converted to WebP;
// SVG and GIF are always kept original, see imageProcessing). Saved in the
// workspace's settings through the shared settings snapshot (see settingsState).
export const useImagePrefsStore = defineStore('imagePrefs', () => {
  const optimizeImages = ref<boolean>(DEFAULT_SETTINGS.optimizeImages)

  // Hydrate from the workspace once at startup (App.vue). Missing/unreadable settings
  // leave the default in place.
  async function load() {
    const settings = await loadSettings()
    optimizeImages.value = settings.optimizeImages
  }

  // User action: update the source of truth and persist.
  function setOptimizeImages(value: boolean) {
    optimizeImages.value = value
    persistSettings({ optimizeImages: value })
  }

  return { optimizeImages, load, setOptimizeImages }
})
