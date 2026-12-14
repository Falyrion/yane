// ------------------------------------------------------------------------------
// The fly-outs of a menu: rows that each open a second list, one at a time.
//
// With a mouse they open on hover, beside the menu. A finger can't hover, so a tap on the
// row opens its list, and another one closes it. On a narrow screen there is no room
// beside the menu either (`isCompact`): the list then takes the place of the menu's rows,
// with the row that opened it left on top as the way back, also with a mouse.
// ------------------------------------------------------------------------------

import { onBeforeUnmount, ref, type Ref } from 'vue'
import { isNarrowScreen } from '@/shared/screen'

// Time to cross the small gap between the menu and the list before it closes.
const CLOSE_DELAY_MS = 120

// `keepOpen` says when the pointer leaving must not close the list, as while typing in it.
export function useFlyout<Panel extends string>(keepOpen: (panel: Panel | null) => boolean = () => false) {
  const openPanel = ref(null) as Ref<Panel | null>
  let hovered = false
  let closeTimer: ReturnType<typeof setTimeout> | undefined

  function show(panel: Panel | null) {
    clearTimeout(closeTimer)
    openPanel.value = panel
  }

  function scheduleClose() {
    clearTimeout(closeTimer)
    closeTimer = setTimeout(() => {
      if (!keepOpen(openPanel.value)) openPanel.value = null
    }, CLOSE_DELAY_MS)
  }

  const canHover = (event: PointerEvent) => event.pointerType === 'mouse' && !isNarrowScreen.value

  // For the row and its list. Touch sends these events too, around every tap.
  function onEnter(event: PointerEvent, panel: Panel) {
    if (!canHover(event)) return
    hovered = true
    show(panel)
  }

  function onLeave(event: PointerEvent) {
    if (!canHover(event)) return
    hovered = false
    scheduleClose()
  }

  // For a click on the row. Under a mouse its list is open already and stays open.
  function toggle(panel: Panel) {
    show(openPanel.value === panel && !hovered ? null : panel)
  }

  onBeforeUnmount(() => clearTimeout(closeTimer))

  return { openPanel, isCompact: isNarrowScreen, onEnter, onLeave, toggle, scheduleClose, close: () => show(null) }
}
