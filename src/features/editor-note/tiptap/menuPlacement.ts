// ------------------------------------------------------------------------------
// Keeps the menus at the caret or a selection on the screen, also in the little room an
// on-screen keyboard leaves: each opens on the side with more room, and gets no taller
// than that room.
//
// Floating UI measures against the part of the page the keyboard leaves visible. A menu
// limits its height with `max-height: min(<its usual height>, var(--menu-room, 100vh))`,
// and scrolls beyond it.
// ------------------------------------------------------------------------------

import { flip, shift, size } from '@floating-ui/dom'

// Least room kept to the edges of the screen and to the block bar, in px.
const EDGE = 8
// A menu never gets lower than this, however little room there is, in px.
const MIN_HEIGHT = 120

// The room to leave on each side: the edges, and the block bar of touch screens, which
// lies over the bottom of the page (see EditorBlockBar).
export function menuPadding() {
  const viewport = window.visualViewport
  const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
  const bar = document.querySelector('.block-bar')?.getBoundingClientRect()
  return { top: EDGE, right: EDGE, bottom: (bar ? Math.max(0, bottom - bar.top) : 0) + EDGE, left: EDGE }
}

// The options of Floating UI's `size`, for a menu with the max-height above.
export const menuSize = () => ({
  padding: menuPadding(),
  apply({ availableHeight, elements }: { availableHeight: number; elements: { floating: HTMLElement } }) {
    elements.floating.style.setProperty('--menu-room', `${Math.max(MIN_HEIGHT, Math.floor(availableHeight))}px`)
  },
})

// For a menu of @tiptap/suggestion. Its own `flip` is off, as that one doesn't know the bar.
export const suggestionPlacement = {
  flip: false,
  floatingUi: {
    middleware: [
      flip(() => ({ padding: menuPadding(), crossAxis: false, flipAlignment: false })),
      shift(() => ({ padding: menuPadding() })),
      size(menuSize),
    ],
  },
}
