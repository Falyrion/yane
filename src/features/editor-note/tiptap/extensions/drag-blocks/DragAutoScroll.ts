// -----------------------------------------------------------------------
// DragAutoScroll extension
//
// Scrolls the note while something is dragged near the top or bottom edge of
// its visible area, so a block can be dropped anywhere in a long note, not only
// where it was on screen when the drag started. The closer the pointer is to
// the edge, the faster it scrolls; pulling it past the edge (onto the top bar or
// out of the pane) scrolls at full speed.
//
// The visible area is the note's scroll container (the nearest scrollable
// ancestor of the editor), less the sticky TopBar at its top, so the top zone
// starts below the bar rather than hidden under it.
//
// While a drag is over the container we keep its last pointer position from
// `dragover` and scroll by a step every animation frame. The loop stops when the
// drag ends or drops, or when no `dragover` came for a moment (the pointer left
// the window). The drop indicator follows on the next `dragover`, which the
// webview keeps sending while the pointer rests.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

// Height of the zone at each edge that scrolls, in px.
const EDGE_ZONE = 64
// Scroll step per frame at the very edge, in px (about 1100px/s at 60fps).
const MAX_STEP = 18
// Stop when the last dragover is older than this, in ms.
const STALE_MS = 400

// The nearest ancestor that scrolls vertically.
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return node
    node = node.parentElement
  }
  return null
}

export const DragAutoScroll = Extension.create({
  name: 'dragAutoScroll',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dragAutoScroll'),
        view(view) {
          let container: HTMLElement | null = null
          let pointerX = 0
          let pointerY = 0
          let lastOver = 0
          let frame = 0

          // Scroll step for the current pointer: negative near the top, positive
          // near the bottom, 0 in between. Eased, so it starts gently.
          function step(): number {
            if (!container) return 0
            const rect = container.getBoundingClientRect()
            if (pointerX < rect.left || pointerX > rect.right) return 0
            const bar = container.querySelector<HTMLElement>('.top-bar')
            const top = bar ? bar.getBoundingClientRect().bottom : rect.top
            const bottom = rect.bottom

            const intoTop = (top + EDGE_ZONE - pointerY) / EDGE_ZONE
            if (intoTop > 0) return -MAX_STEP * Math.min(1, intoTop) ** 2
            const intoBottom = (pointerY - (bottom - EDGE_ZONE)) / EDGE_ZONE
            if (intoBottom > 0) return MAX_STEP * Math.min(1, intoBottom) ** 2
            return 0
          }

          function tick() {
            frame = 0
            if (!container || performance.now() - lastOver > STALE_MS) return stop()
            const delta = step()
            if (delta) container.scrollTop += delta
            frame = requestAnimationFrame(tick)
          }

          function stop() {
            if (frame) cancelAnimationFrame(frame)
            frame = 0
            container = null
          }

          function onDragOver(event: DragEvent) {
            if (!container) {
              // Only drags over this note's scroll area.
              const scroller = scrollParentOf(view.dom)
              if (!scroller || !(event.target instanceof Node) || !scroller.contains(event.target)) return
              container = scroller
            }
            pointerX = event.clientX
            pointerY = event.clientY
            lastOver = performance.now()
            if (!frame) frame = requestAnimationFrame(tick)
          }

          // Capture phase on the document, so it also runs while the pointer is
          // over the top bar or a block that handles the drag itself.
          document.addEventListener('dragover', onDragOver, true)
          document.addEventListener('dragend', stop, true)
          document.addEventListener('drop', stop, true)

          return {
            destroy() {
              stop()
              document.removeEventListener('dragover', onDragOver, true)
              document.removeEventListener('dragend', stop, true)
              document.removeEventListener('drop', stop, true)
            },
          }
        },
      }),
    ]
  },
})
