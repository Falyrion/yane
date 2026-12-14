// ------------------------------------------------------------------------------
// Dragging a tab along the strip to reorder it (see TabStrip.vue).
//
// The dragged tab follows the pointer and the others slide out of its way, but only by
// transforms: the list keeps its order until the tab is dropped. So a drag can be
// called off at any time, and the order is saved once.
//
// Pointer events rather than the browser's drag and drop, which would show a ghost of the
// tab instead of moving it, and never starts once the strip has prevented a mousedown to
// leave the focus in a note.
// ------------------------------------------------------------------------------

import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'

// Where a tab sits in the list when nothing is moved, in px from the start of what the
// list scrolls.
export interface Slot {
  left: number
  width: number
}

interface Drag {
  id: string
  slots: Slot[]
  end: number // how far right the tab can go, in the list's px
  from: number
  to: number
  offset: number // how far the tab is from its slot
}

// How far the pointer moves before a press is a drag and no longer a click.
const THRESHOLD = 5
// Near an end of the list, the pointer scrolls it, faster the further it goes.
const SCROLL_EDGE = 40
const SCROLL_SPEED = 0.8 // px per ms at most
const SETTLE_MS = 200

const rightOf = (slot: Slot) => slot.left + slot.width

// Keeps the tab between the first slot and `end`, or the last slot if that is further.
export function clampOffset(slots: Slot[], from: number, offset: number, end: number): number {
  const min = slots[0].left - slots[from].left
  const max = Math.max(end, rightOf(slots[slots.length - 1])) - rightOf(slots[from])
  return Math.min(Math.max(offset, min), max)
}

// The index a tab dropped here gets: it takes the place of every tab whose middle its
// leading edge has passed.
export function dropIndex(slots: Slot[], from: number, offset: number): number {
  const middle = (i: number) => slots[i].left + slots[i].width / 2
  let to = from
  while (to < slots.length - 1 && rightOf(slots[from]) + offset > middle(to + 1)) to++
  while (to > 0 && slots[from].left + offset < middle(to - 1)) to--
  return to
}

// `rightEdge` is where in the window the empty part of the title bar ends. A tab can be
// dragged past the last one up to there, and slides back to the row when dropped. It
// pushes `newButton` along, which comes after all tabs.
export function useTabStripDrag(
  list: Ref<HTMLElement | null>,
  newButton: Ref<HTMLElement | null>,
  ids: () => string[],
  move: (id: string, to: number) => void,
  rightEdge: () => number,
) {
  const drag = shallowRef<Drag | null>(null)
  // The tab above the others: the dragged one, until it has settled in its place.
  const raisedId = ref<string | null>(null)
  // Whether there are more tabs than fit. The list then scrolls and cuts off what is
  // outside it, so the tab stays in the row.
  const scrolls = ref(false)
  const canLeaveRow = computed(() => raisedId.value !== null && !scrolls.value)

  let press: { id: string, pointerId: number, clientX: number, grabX: number, dragged: boolean } | null = null
  let pointerX = 0
  let frame = 0
  let settling: Animation[] = []

  // A position in the window as one in the list, which may be scrolled.
  function toListX(clientX: number): number {
    const el = list.value!
    return clientX - el.getBoundingClientRect().left + el.scrollLeft
  }

  // ----------------------------------------------------------------------------
  // What the strip shows
  // ----------------------------------------------------------------------------

  // The tabs in the order they are seen in, which during a drag isn't yet the list's.
  const order = computed(() => {
    const shown = [...ids()]
    if (drag.value) shown.splice(drag.value.to, 0, ...shown.splice(drag.value.from, 1))
    return shown
  })

  // The transform that puts the tab at `index` of the list where it is seen.
  function transformOf(index: number): string | undefined {
    if (!drag.value) return undefined
    const { slots, from, to, offset } = drag.value
    if (index === from) return `translateX(${offset}px)`

    const room = slots[from].width + slots[1].left - rightOf(slots[0])
    if (index > from && index <= to) return `translateX(${-room}px)`
    if (index < from && index >= to) return `translateX(${room}px)`
    return undefined
  }

  // The transform that keeps the new-tab button behind a tab dragged past the last one.
  const newButtonTransform = computed(() => {
    if (!drag.value) return undefined
    const { slots, from, offset } = drag.value
    const past = rightOf(slots[from]) + offset - rightOf(slots[slots.length - 1])
    return past > 0 ? `translateX(${past}px)` : undefined
  })

  // ----------------------------------------------------------------------------
  // The drag
  // ----------------------------------------------------------------------------

  function start() {
    const el = list.value
    const from = ids().indexOf(press!.id)
    if (!el || from === -1 || ids().length < 2) return

    // A tab still on its way from the last drop would be measured off its slot.
    settling.forEach((animation) => animation.finish())
    const slots = [...el.children].map((tab) => {
      const { left, width } = tab.getBoundingClientRect()
      return { left: toListX(left), width }
    })

    scrolls.value = el.scrollWidth > el.clientWidth + 1
    // What comes after the last tab: the list's own space at its end and the button.
    const room = parseFloat(getComputedStyle(el).paddingRight) + (newButton.value?.offsetWidth ?? 0)
    const end = scrolls.value ? 0 : toListX(rightEdge()) - room

    press!.dragged = true
    drag.value = { id: press!.id, slots, end, from, to: from, offset: 0 }
    raisedId.value = press!.id
    // Other elements don't react to the pointer while it has a tab.
    el.setPointerCapture(press!.pointerId)
    let last = performance.now()
    const tick = (now: number) => {
      scrollAtEdge(now - last)
      last = now
      place()
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }

  function place() {
    if (!drag.value || !press) return
    const { slots, from, end } = drag.value
    const offset = clampOffset(slots, from, toListX(pointerX) - press.grabX, end)
    if (offset === drag.value.offset) return
    drag.value = { ...drag.value, offset, to: dropIndex(slots, from, offset) }
  }

  function scrollAtEdge(elapsed: number) {
    const el = list.value!
    const { left, right } = el.getBoundingClientRect()
    const beyond = Math.max(pointerX - (right - SCROLL_EDGE), 0) - Math.max(left + SCROLL_EDGE - pointerX, 0)
    const speed = Math.min(Math.max(beyond / SCROLL_EDGE, -1), 1) * SCROLL_SPEED
    if (speed !== 0) el.scrollLeft += speed * elapsed
  }

  // Ends the drag, putting the tab in its new place or back into its old one. The tabs
  // slide from where they are seen now to where the list then has them.
  async function finish(drop: boolean) {
    if (!drag.value || !list.value) return
    const { id, from, to } = drag.value
    const moved = [...list.value.children, ...(newButton.value ? [newButton.value] : [])]
    const seen = moved.map((el) => ({ el, left: el.getBoundingClientRect().left }))

    cancelAnimationFrame(frame)
    drag.value = null
    if (drop && to !== from) move(id, to)
    await nextTick()

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    settling = still ? [] : seen.flatMap(({ el, left }) => {
      const distance = left - el.getBoundingClientRect().left
      if (!el.isConnected || Math.abs(distance) < 0.5) return []
      return el.animate(
        [{ transform: `translateX(${distance}px)` }, { transform: 'none' }],
        { duration: SETTLE_MS, easing: 'ease' },
      )
    })
    await Promise.allSettled(settling.map((animation) => animation.finished))
    if (!drag.value) raisedId.value = null
  }

  // A tab was opened or closed meanwhile, so the places measured are no longer right.
  watch(() => ids().length, () => finish(false))

  // ----------------------------------------------------------------------------
  // The pointer
  // ----------------------------------------------------------------------------

  // Not for touch, where a swipe scrolls the strip.
  function onPointerDown(event: PointerEvent, id: string) {
    if (event.button !== 0 || event.pointerType === 'touch') return
    if (!list.value || (event.target as Element).closest('.tab__close')) return

    release()
    pointerX = event.clientX
    press = { id, pointerId: event.pointerId, clientX: event.clientX, grabX: toListX(event.clientX), dragged: false }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('keydown', onKeydown, true)
  }

  function release() {
    press = null
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('keydown', onKeydown, true)
  }

  function onPointerMove(event: PointerEvent) {
    pointerX = event.clientX
    if (press && !press.dragged && Math.abs(pointerX - press.clientX) >= THRESHOLD) start()
    place()
  }

  function onPointerUp(event: PointerEvent) {
    onPointerMove(event)
    if (press?.dragged) swallowClick()
    void finish(true)
    release()
  }

  function onPointerCancel() {
    void finish(false)
    release()
  }

  // The press goes on after Escape, so that letting go still isn't a click.
  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !drag.value) return
    event.preventDefault()
    event.stopPropagation()
    void finish(false)
  }

  // The click that follows a pointerup comes before any timer.
  function swallowClick() {
    const swallow = (event: MouseEvent) => event.stopPropagation()
    window.addEventListener('click', swallow, true)
    setTimeout(() => window.removeEventListener('click', swallow, true))
  }

  onBeforeUnmount(() => {
    cancelAnimationFrame(frame)
    release()
  })

  return { drag, raisedId, canLeaveRow, order, transformOf, newButtonTransform, onPointerDown }
}
