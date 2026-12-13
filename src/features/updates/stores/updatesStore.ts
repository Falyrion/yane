import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useRootPathStore } from '@/features/workspace'
import { checkLatestRelease, type UpdateResult } from '@/features/updates/model/release'
import { isTauri } from '@/shared/platform'
// The app's version, set in package.json (see Settings.vue).
import { version as appVersion } from '../../../../package.json'

// Looks for a newer release on GitHub: once when the app starts, unless the user
// turned that off (checkForUpdates in the workspace store), and from the button in
// Settings. The app only says there is one; the user downloads it themselves.
export const useUpdatesStore = defineStore('updates', () => {
  // What the last check found, for Settings. Null before one has something to say.
  const result = ref<UpdateResult | null>(null)

  // Whether a check from Settings is running.
  const checking = ref(false)

  // Whether the toast about a newer release is shown.
  const toastOpen = ref(false)

  let startCheckDone = false

  // The check at startup. The app calls this whenever a workspace opens, so on the
  // first start nothing is sent before the user has seen the checkbox on the welcome
  // page; only the first call counts. Only a newer release is reported: being offline
  // is nothing to bother the user with.
  async function checkOnStart(): Promise<void> {
    if (startCheckDone || !isTauri()) return
    startCheckDone = true
    if (!useRootPathStore().checkForUpdates) return

    const found = await checkLatestRelease(appVersion)
    if (found.kind !== 'available') return
    result.value = found
    toastOpen.value = true
  }

  // User action: check now. Settings shows every outcome, so there's no toast.
  async function checkNow(): Promise<void> {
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
