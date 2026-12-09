import { reactive } from 'vue'

// App-level singleton for the "Search pages" dialog. The sidebar's search button and
// the Mod+K shortcut open it; the one <SearchPagesDialog> (mounted in App.vue) shows
// it and closes it once a page is picked or the user dismisses it.

const state = reactive({ open: false })

function open() {
  state.open = true
}

function close() {
  state.open = false
}

export function useSearchPages() {
  return { state, open, close }
}
