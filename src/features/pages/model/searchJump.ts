// What was searched for when a search result is opened, so that the page's editor can show
// the place it was found at. Editors take it once the page is on screen. A page that is on
// screen already doesn't load again, so its editor watches for it.

import { readonly, shallowRef } from 'vue'

const jump = shallowRef<{ uuid: string, typed: string } | null>(null)

export const pendingSearchJump = readonly(jump)

// The page `uuid` is about to open for a search for `typed`.
export function setSearchJump(uuid: string, typed: string): void {
  jump.value = { uuid, typed }
}

// Forgets a jump that wasn't taken, as when its page couldn't be loaded.
export function clearSearchJump(): void {
  jump.value = null
}

// What to look for in the page `uuid`, or null when it wasn't opened from a search. Asking
// takes it, so a page only jumps once.
export function takeSearchJump(uuid: string): string | null {
  if (jump.value?.uuid !== uuid) return null
  const { typed } = jump.value
  jump.value = null
  return typed
}
