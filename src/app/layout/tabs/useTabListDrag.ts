// ------------------------------------------------------------------------------
// Dragging a tab up or down the list to reorder it (see TabList.vue). A finger has to hold
// the tab first, as a swipe scrolls the list; a mouse drags it right away.
//
// Like in the strip (see useTabStripDrag), the tab follows the pointer and the others slide out
// of its way only by transforms, and the order changes once, when the tab is dropped.
// ------------------------------------------------------------------------------

import { onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'

interface Drag {
  id: string
  from: number
  to: number
  offset: number // how far the tab is from its place, in px
}

interface Press {
  id: string
  pointerId: number
  touch: boolean
  startY: number
  y: number // where the pointer is now
  scrollTop: number // of the list, when the press began
}

// The same as for the pages in the sidebar (see useFileTreeTouchDrag).
const HOLD_MS = 400
const SLOP = 8
const SCROLL_EDGE = 48 // px
const SCROLL_SPEED = 600 // px per second

// Where a tab moved by `distance` is: kept within the list, and the place it would take.
// `pitch` is the height of a row with the gap after it.
export function placeAt(from: number, distance: number, count: number, pitch: number) {
  const offset = Math.min(Math.max(distance, -from * pitch), (count - 1 - from) * pitch)
  return { offset, to: from + Math.round(offset / pitch) }
}

export function useTabListDrag(
  list: Ref<HTMLElement | null>,
  ids: () => string[],
  move: (id: string, to: number) => void,
) {
  const drag = shallowRef<Drag | null>(null)

  let press: Press | null = null
  let pitch = 1
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let wasDragged = false // the last press, until the next one
  let scrollFrame = 0
  let scrolledAt = 0 // when the last step was, 0 before the first

  function onPointerDown(event: PointerEvent, id: string) {
    cancel()
    wasDragged = false
    if (event.button !== 0 || !event.isPrimary || !list.value) return
    press = {
      id,
      pointerId: event.pointerId,
      touch: event.pointerType === 'touch',
      startY: event.clientY,
      y: event.clientY,
      scrollTop: list.value.scrollTop,
    }
    if (press.touch) holdTimer = setTimeout(lift, HOLD_MS)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', cancel)
  }

  function lift() {
    const rows = list.value?.children
    const from = press ? ids().indexOf(press.id) : -1
    if (!press || !rows || from === -1) return
    const first = rows[0] as HTMLElement
    const second = rows[1] as HTMLElement | undefined
    pitch = second ? second.offsetTop - first.offsetTop : first.offsetHeight
    wasDragged = true
    drag.value = { id: press.id, from, to: from, offset: 0 }
    if (press.touch) navigator.vibrate?.(10)
  }

  function onPointerMove(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointerId) return
    press.y = event.clientY
    if (!drag.value) {
      if (Math.abs(press.y - press.startY) <= SLOP) return
      if (press.touch) return cancel() // scrolling
      lift()
    }
    place()
    if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollAlong)
  }

  function place() {
    if (!press || !drag.value || !list.value) return
    const distance = press.y - press.startY + list.value.scrollTop - press.scrollTop
    drag.value = { ...drag.value, ...placeAt(drag.value.from, distance, ids().length, pitch) }
  }

  // Near the top and bottom, a list longer than its box scrolls along.
  function scrollAlong(now: number) {
    const seconds = scrolledAt ? Math.min(now - scrolledAt, 100) / 1000 : 0
    scrollFrame = scrolledAt = 0
    if (!press || !drag.value || !list.value) return
    const { top, bottom } = list.value.getBoundingClientRect()
    const into = Math.max(0, press.y - (bottom - SCROLL_EDGE)) - Math.max(0, top + SCROLL_EDGE - press.y)
    if (!into) return // started again by the next move
    // At least a pixel, as a smaller step can be rounded away.
    const step = Math.max(-1, Math.min(into / SCROLL_EDGE, 1)) * SCROLL_SPEED * seconds
    if (seconds) list.value.scrollTop += Math.sign(step) * Math.max(1, Math.abs(step))
    scrolledAt = now
    place()
    scrollFrame = requestAnimationFrame(scrollAlong)
  }

  function onPointerUp(event: PointerEvent) {
    if (event.pointerId !== press?.pointerId) return
    const dropped = drag.value
    cancel()
    if (dropped && dropped.to !== dropped.from) move(dropped.id, dropped.to)
  }

  function cancel() {
    clearTimeout(holdTimer)
    cancelAnimationFrame(scrollFrame)
    scrollFrame = scrolledAt = 0
    press = null
    drag.value = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', cancel)
  }

  // Keeps the list from scrolling under a lifted tab, which would also end the press.
  function onTouchMove(event: TouchEvent) {
    if (drag.value && event.cancelable) event.preventDefault()
  }

  // Letting go of a dragged tab isn't a click on it. One from the keyboard has no detail.
  function onClickCapture(event: MouseEvent) {
    if (wasDragged && event.detail !== 0) event.stopPropagation()
    wasDragged = false
  }

  // How far the row at `index` is moved out of the way, or along with the pointer.
  function transformOf(index: number): string | undefined {
    if (!drag.value) return undefined
    const { from, to, offset } = drag.value
    if (index === from) return `translateY(${offset}px)`
    if (index > from && index <= to) return `translateY(${-pitch}px)`
    if (index < from && index >= to) return `translateY(${pitch}px)`
    return undefined
  }

  // A tab was opened or closed meanwhile, so the places are no longer right.
  watch(() => ids().length, cancel)
  onBeforeUnmount(cancel)

  return { drag, transformOf, cancel, onPointerDown, onTouchMove, onClickCapture }
}
