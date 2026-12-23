// Where the reader was in a note: what's scrolled into view and where the caret is. Read
// when a note's tab is left and put back when it's shown again (see EditFile). Also scrolls
// a note to a place in it.

import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

export interface NotePosition {
  selection: unknown // Selection.toJSON()
  focused: boolean
  scrollTop: number
  // The top-level block at the top of the pane, and how far its top edge is from the
  // pane's. Null while the title or banner is still in view.
  block: { index: number, offset: number } | null
}

// How far down the pane a place that is scrolled to ends up, as a part of its height.
const PLACE_AT = 0.3

// How long a scroll position is held while the note's content is still growing.
const HOLD_MS = 2000

function scrollerOf(view: EditorView): HTMLElement | null {
  return view.dom.closest<HTMLElement>('.main-content')
}

function blockElement(view: EditorView, index: number): HTMLElement | null {
  let found: HTMLElement | null = null
  view.state.doc.forEach((_node, pos, i) => {
    if (i !== index) return
    const dom = view.nodeDOM(pos)
    if (dom instanceof HTMLElement) found = dom
  })
  return found
}

function topBlock(view: EditorView, paneTop: number): NotePosition['block'] {
  let block: NotePosition['block'] = null
  view.state.doc.forEach((_node, pos, index) => {
    if (block) return
    const dom = view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return
    const rect = dom.getBoundingClientRect()
    if (rect.bottom > paneTop) block = { index, offset: rect.top - paneTop }
  })
  const first = block as NotePosition['block']
  return first && first.index === 0 && first.offset > 0 ? null : first
}

export function readNotePosition(view: EditorView): NotePosition | null {
  const scroller = scrollerOf(view)
  if (!scroller) return null
  return {
    selection: view.state.selection.toJSON(),
    focused: view.hasFocus(),
    scrollTop: scroller.scrollTop,
    block: topBlock(view, scroller.getBoundingClientRect().top),
  }
}

function scrollToPosition(view: EditorView, scroller: HTMLElement, position: NotePosition) {
  const { block, scrollTop } = position
  const el = block && blockElement(view, block.index)
  if (!block || !el) {
    scroller.scrollTop = scrollTop
    return
  }
  scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - block.offset
}

// The saved selection, or the start of the note when there is none or it doesn't fit
// the note any more.
function selectionFor(view: EditorView, position: NotePosition | null): Selection {
  const { doc } = view.state
  try {
    if (position) return Selection.fromJSON(doc, position.selection)
  } catch {
    // The note changed since.
  }
  return Selection.atStart(doc)
}

// Puts a note back at `position`, or at its start for null. The scroll position is tied
// to a block rather than to pixels: images and embeds above it only get their height
// once they load, so the block is kept in place until that has settled or the user does
// something. Returns a function that lets go of it early.
export function restoreNotePosition(view: EditorView, position: NotePosition | null): () => void {
  const scroller = scrollerOf(view)
  if (!scroller) return () => {}

  const selection = selectionFor(view, position)
  if (!selection.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(selection))

  if (!position) {
    scroller.scrollTop = 0
    return () => {}
  }

  // Focusing doesn't scroll, so the note stays where it was even if the caret is elsewhere.
  if (position.focused) view.focus()
  return holdScroll(view, scroller, () => scrollToPosition(view, scroller, position))
}

// Scrolls a note to what is at `pos`: text, or the node starting there when `node` is set.
// Returns a function that lets go of it early.
export function scrollToPlace(view: EditorView, pos: number, node: boolean): () => void {
  const scroller = scrollerOf(view)
  if (!scroller) return () => {}

  const element = () => {
    const dom = node ? view.nodeDOM(pos) : view.domAtPos(pos, 1).node
    return dom instanceof HTMLElement ? dom : dom?.parentElement
  }
  // Blocks that scroll by themselves, such as long lines of code and wide tables.
  element()?.scrollIntoView({ block: 'nearest', inline: 'nearest' })

  return holdScroll(view, scroller, () => {
    const top = node ? element()?.getBoundingClientRect().top : view.coordsAtPos(pos, 1).top
    if (top === undefined) return
    scroller.scrollTop += top - scroller.getBoundingClientRect().top - scroller.clientHeight * PLACE_AT
  })
}

// Scrolls with `scroll` now, and again whenever the page changes its height, until that has
// settled or the user does something. Returns a function that lets go of it early.
function holdScroll(view: EditorView, scroller: HTMLElement, scroll: () => void): () => void {
  scroll()
  const observer = new ResizeObserver(() => {
    if (view.isDestroyed) release()
    else scroll()
  })
  const events = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const
  const release = () => {
    clearTimeout(timer)
    observer.disconnect()
    for (const type of events) window.removeEventListener(type, release, true)
  }
  const timer = setTimeout(release, HOLD_MS)
  // The whole page, as the banner and title above the editor can change height too.
  observer.observe(scroller.firstElementChild ?? view.dom)
  for (const type of events) window.addEventListener(type, release, { capture: true, passive: true })
  return release
}
