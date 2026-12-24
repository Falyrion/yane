import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useRootPathStore } from '@/features/workspace'
import { checkLatestRelease, type UpdateResult } from '@/features/updates/model/release'
import { isTauri } from '@/shared/platform'
import { showDesktopOnly } from '@/shared/platform/desktopOnly'
// The app's version, set in package.json (see Settings.vue).
import { version as appVersion } from '../../../../package.json'

// Looks for a newer release on GitHub: once on each start but the first, unless the
// user turned that off (checkForUpdates in the workspace store), and from the button in
// Settings. The app only says there is one; the user downloads it themselves.
export const useUpdatesStore = defineStore('updates', () => {
  // What the last check found, for Settings. Null before one has something to say.
  const result = ref<UpdateResult | null>(null)

  // Whether a check from Settings is running.
  const checking = ref(false)

  // Whether the toast about a newer release is shown.
  const toastOpen = ref(false)

  // The check at startup, after the workspace store has read config.json. The first
  // start sends nothing, which leaves the user time to turn this off in Settings. Only
  // a newer release is reported: being offline is nothing to bother the user with.
  async function checkOnStart(): Promise<void> {
    const { checkForUpdates, firstStart } = useRootPathStore()
    if (!isTauri() || firstStart || !checkForUpdates) return

    const found = await checkLatestRelease(appVersion)
    if (found.kind !== 'available') return
    result.value = found
    toastOpen.value = true
  }

  // User action: check now. Settings shows every outcome, so there's no toast.
  // The browser demo is always the newest version, so there it only says that updates
  // are a desktop app thing.
  async function checkNow(): Promise<void> {
    if (!isTauri()) {
      showDesktopOnly()
      return
    }
    if (checking.value) return
    checking.value = true
    result.value = null
    result.value = await checkLatestRelease(appVersion)
    checking.value = false
  }

  function closeToast() {
    toastOpen.value = false
  }

  return { result, checking, toastOpen, checkOnStart, checkNow, closeToast }
})
