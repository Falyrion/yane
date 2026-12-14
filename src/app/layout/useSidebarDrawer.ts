// ------------------------------------------------------------------------------
// The sidebar on narrow screens (phones), where it would leave no room for the page.
//
// There it is a drawer that slides over the page (see Sidebar.vue), opened by the menu
// button in the title bar. Whether it is open is kept here and not in the settings: those
// hold the rail of wide screens, which using a phone must not change.
// ------------------------------------------------------------------------------

import { computed, ref, watch } from 'vue'
import { isNarrowScreen } from '@/shared/screen'

const opened = ref(false)
const isOpen = computed(() => isNarrowScreen.value && opened.value)

// Turning a phone or resizing the window never brings back a drawer left open.
watch(isNarrowScreen, () => { opened.value = false })

export function useSidebarDrawer() {
  return {
    isNarrow: isNarrowScreen,
    isOpen,
    toggle: () => { opened.value = !opened.value },
    close: () => { opened.value = false },
  }
}
