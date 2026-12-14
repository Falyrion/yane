// ------------------------------------------------------------------------------
// What kind of screen the app is on, as refs that follow along when it changes (a window
// is resized, a tablet's keyboard is taken off).
//
// For behaviour only: a component's looks belong in `@media` rules with the same queries.
// ------------------------------------------------------------------------------

import { readonly, ref, type Ref } from 'vue'

function follow(query: string): Readonly<Ref<boolean>> {
  const media = window.matchMedia(query)
  const matches = ref(media.matches)
  media.addEventListener('change', (event) => { matches.value = event.matches })
  return readonly(matches)
}

// A phone's width. Just below the desktop window's minimum (minWidth in tauri.conf.json),
// so only a browser gets the narrow layout.
export const isNarrowScreen = follow('(max-width: 719.98px)')

// Used with a finger rather than a mouse or trackpad.
export const isTouchScreen = follow('(pointer: coarse)')

// Whether a click or context menu came from a finger. Those are pointer events in most
// browsers, but typed as mouse events.
export const isTouchEvent = (event: MouseEvent) => (event as PointerEvent).pointerType === 'touch'
