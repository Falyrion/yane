// ------------------------------------------------------------------------------
// Places a picker with a search field (emoji, special characters, page links) at the caret,
// within the part of the page an on-screen keyboard leaves visible.
//
// Unlike the menus of menuPlacement.ts it stays put while its content changes height, so
// the search field doesn't move under what is being typed.
// ------------------------------------------------------------------------------

import { shallowRef, watch, type Ref } from 'vue'
import type { Editor } from '@tiptap/core'

// The gap to the caret, and the least room kept to the edges of the screen, in px.
const GAP = 6
const EDGE = 8
// As tall as the pickers usually get. With this much room below the caret they open there.
const USUAL_HEIGHT = 400
// A picker never gets lower than this, however little room there is, in px.
const MIN_HEIGHT = 160

interface Box { left: number, top: number, right: number, bottom: number }

export function placeAtCaret(caret: Box, size: { width: number, height: number }, screen: Box) {
  const below = screen.bottom - EDGE - (caret.bottom + GAP)
  const above = caret.top - GAP - (screen.top + EDGE)
  const isBelow = below >= Math.min(USUAL_HEIGHT, above)

  const room = Math.max(MIN_HEIGHT, Math.floor(isBelow ? below : above))
  const height = Math.min(size.height, room)
  const top = isBelow ? caret.bottom + GAP : caret.top - GAP - height

  // The screen's left and top edges win when it doesn't fit.
  const within = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))
  return {
    room,
    top: within(top, screen.top + EDGE, screen.bottom - EDGE - height),
    left: within(caret.left, screen.left + EDGE, screen.right - EDGE - size.width),
  }
}

function visibleScreen(): Box {
  const viewport = window.visualViewport
  if (!viewport) return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  const { offsetLeft: left, offsetTop: top, width, height } = viewport
  return { left, top, right: left + width, bottom: top + height }
}

// Returns the style for `popover`, a fixed element that is there only while open. It should
// limit its height with `max-height: var(--menu-room)`.
export function useCaretPopover(popover: Ref<HTMLElement | null>, getEditor: () => Editor | null | undefined) {
  const style = shallowRef<Record<string, string>>({})

  watch(popover, (el, _prev, onCleanup) => {
    const editor = getEditor()
    if (!el || !editor) return

    // Where it was opened, also after something was inserted there.
    const openedAt = editor.state.selection.head
    let tallest = 0

    const place = () => {
      if (editor.isDestroyed) return
      tallest = Math.max(tallest, el.offsetHeight)
      const caret = editor.view.coordsAtPos(Math.min(openedAt, editor.state.doc.content.size))
      const { left, top, room } = placeAtCaret(caret, { width: el.offsetWidth, height: tallest }, visibleScreen())
      style.value = { left: `${left}px`, top: `${top}px`, '--menu-room': `${room}px` }
    }
    place()

    // Its content loads after it opened, the keyboard comes and goes, the note scrolls.
    const resizes = new ResizeObserver(place)
    resizes.observe(el)
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    window.visualViewport?.addEventListener('resize', place)
    window.visualViewport?.addEventListener('scroll', place)
    onCleanup(() => {
      resizes.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
      window.visualViewport?.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('scroll', place)
    })
  }, { flush: 'post' })

  return style
}
