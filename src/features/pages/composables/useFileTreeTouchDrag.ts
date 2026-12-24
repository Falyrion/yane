import { reactive } from 'vue'
import type { PageNode } from '../model/types'
import { useFilesStore } from '../stores/useFilesStore'
import { useFileTreeCollapse } from './useFileTreeCollapse'
import { useFileTreeContextMenu } from './useFileTreeContextMenu'
import { dropPositionAt, useFileTreeDrag } from './useFileTreeDrag'

// Moving pages in the file tree with a finger: press and hold a row until it lifts, then
// drag it. Holding without moving opens the page's menu on release, like a right-click.
//
// The browser's own drag and drop, which a mouse uses here, isn't an option: on a phone it
// starts on the same long press as the browser's menu for links, or not at all. The drag
// state and the rules are shared with it (see useFileTreeDrag and the files store).
//
// Touch events and not pointer events, since only those can stop the sidebar from scrolling
// once the finger is down. App-level singleton: there is one finger to follow.

// How long to hold before the row lifts. Shorter than the browsers' own long press.
const HOLD_MS = 400
// A finger that moves further than this before that is scrolling, in px. Once lifted, it
// takes as much to count as a drag, as a finger never rests quite still.
const SLOP = 8
// Near the top and bottom of the sidebar the tree scrolls along, in px and px per second.
const SCROLL_EDGE = 56
const SCROLL_SPEED = 600

interface TouchDragState {
  node: PageNode | null   // the lifted page (null = none)
  x: number               // where the finger is
  y: number
}

const state = reactive<TouchDragState>({ node: null, x: 0, y: 0 })

const drag = useFileTreeDrag()

let pressed: { node: PageNode, x: number, y: number, scroller: HTMLElement | null } | null = null
let moved = false
let holdTimer: ReturnType<typeof setTimeout> | undefined
let scrollFrame = 0
let scrolledAt = 0 // when the last step was, 0 before the first

// The sidebar part that scrolls, around `row`.
function scrollerOf(row: HTMLElement): HTMLElement | null {
  for (let el = row.parentElement; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  }
  return null
}

function onStart(event: TouchEvent, node: PageNode) {
  cancel()
  if (event.touches.length !== 1) return
  const { clientX: x, clientY: y } = event.touches[0]
  pressed = { node, x, y, scroller: scrollerOf(event.currentTarget as HTMLElement) }
  holdTimer = setTimeout(lift, HOLD_MS)
}

function lift() {
  if (!pressed) return
  const { node, x, y } = pressed
  Object.assign(state, { node, x, y })
  drag.start(node.uuid)
  navigator.vibrate?.(10)
}

function onMove(event: TouchEvent) {
  if (!pressed) return
  if (event.touches.length !== 1) return cancel()

  const { clientX: x, clientY: y } = event.touches[0]
  const isFar = Math.hypot(x - pressed.x, y - pressed.y) > SLOP
  if (!state.node) {
    if (isFar) cancel()
    return
  }

  event.preventDefault() // no scrolling
  state.x = x
  state.y = y
  if (!moved && !isFar) return
  moved = true
  updateTarget()
  if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollAlong)
}

// Marks where the page would land: on the row under the finger, if it may go there.
function updateTarget() {
  const source = drag.state.sourceUuid
  const row = document.elementFromPoint(state.x, state.y)?.closest<HTMLElement>('[data-file-tree-page]')
  const target = row?.dataset.fileTreePage
  const position = row && dropPositionAt(row, state.y)
  if (source && target && position && useFilesStore().canMoveNode(source, target, position)) {
    drag.setTarget(target, position)
  } else {
    drag.clearTarget()
  }
}

function scrollAlong(now: number) {
  const seconds = scrolledAt ? Math.min(now - scrolledAt, 100) / 1000 : 0
  scrollFrame = scrolledAt = 0
  const scroller = pressed?.scroller
  if (!state.node || !scroller) return

  const { top, bottom } = scroller.getBoundingClientRect()
  const into = Math.max(0, state.y - (bottom - SCROLL_EDGE)) - Math.max(0, top + SCROLL_EDGE - state.y)
  if (!into) return // started again by the next move
  // At least a pixel, as a smaller step can be rounded away.
  const step = Math.max(-1, Math.min(into / SCROLL_EDGE, 1)) * SCROLL_SPEED * seconds
  if (seconds) scroller.scrollTop += Math.sign(step) * Math.max(1, Math.abs(step))
  scrolledAt = now
  updateTarget()
  scrollFrame = requestAnimationFrame(scrollAlong)
}

function onEnd(event: TouchEvent) {
  const { node, x, y } = state
  if (!node) return cancel()

  event.preventDefault() // no click, which would open the page
  const { targetUuid, position } = drag.state
  const wasMoved = moved
  cancel()
  if (!wasMoved) {
    useFileTreeContextMenu().openAt({ clientX: x, clientY: y }, node, 'tree')
  } else if (targetUuid && position) {
    useFilesStore().moveNode(node.uuid, targetUuid, position)
    if (position === 'inside') useFileTreeCollapse().expand(targetUuid)
  }
}

function cancel() {
  clearTimeout(holdTimer)
  cancelAnimationFrame(scrollFrame)
  scrollFrame = scrolledAt = 0
  if (state.node) drag.clear()
  pressed = null
  moved = false
  state.node = null
}

// Whether a finger is down on a row, so what the browser makes of that can be ignored.
const isPressed = () => pressed !== null

export function useFileTreeTouchDrag() {
  return { state, onStart, onMove, onEnd, cancel, isPressed }
}
