// -----------------------------------------------------------------------
// Desktop-only features
//
// Some actions need the file system or the OS (revealing a page in the file explorer,
// saving a template), which the browser build doesn't have. Their buttons stay in the
// browser all the same: clicking one says it's a desktop app feature, with a link to
// get the app (DesktopOnlyToast.vue), instead of doing nothing.
// -----------------------------------------------------------------------

import { ref } from 'vue'

const TOAST_MS = 6000

// Whether the "only in the desktop app" toast is showing.
export const desktopOnlyToastOpen = ref(false)

let toastTimer: ReturnType<typeof setTimeout> | undefined

// Says that the action just picked only works in the desktop app. Call it from the
// action itself when it finds it isn't running there.
export function showDesktopOnly() {
  desktopOnlyToastOpen.value = true
  clearTimeout(toastTimer)
  toastTimer = setTimeout(closeDesktopOnly, TOAST_MS)
}

export function closeDesktopOnly() {
  clearTimeout(toastTimer)
  desktopOnlyToastOpen.value = false
}
