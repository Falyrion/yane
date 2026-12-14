// ------------------------------------------------------------------------------
// Where a page's own bar (its title and menu, see TopBar.vue) goes instead of the top of
// the page: into the title bar on narrow screens, so there is one bar and not two. The
// title bar sets it, as the page can't know about the app around it. Null where the bar
// stays with the page.
// ------------------------------------------------------------------------------

import { shallowRef } from 'vue'

export const pageBarTarget = shallowRef<HTMLElement | null>(null)
