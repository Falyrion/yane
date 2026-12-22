// ------------------------------------------------------------------------------
// Recently opened pages, most-recent-first, as a list of page uuids.
//
// Kept in the workspace store as state of this device (local_recents in the workspace
// database), which drops a page's entry when the page is deleted. A list that can't be
// read is empty, with no risk to the page tree.
//
// The editor host records an open whenever a page is shown (see EditorHost.vue); the
// sidebar renders the first few that still exist in the tree (see Sidebar.vue).
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { ref } from 'vue'
import { activeWorkspaceStore, writeInBackground } from '@/features/storage'

// How many opens we remember. The sidebar shows far fewer, but keeping a deeper
// history means deleting a few pages won't immediately shrink the visible list.
const MAX_HISTORY = 30

export const useRecentsStore = defineStore('recents', () => {
  const recents = ref<string[]>([])

  // Called at startup and whenever the workspace changes (see App.vue).
  async function load() {
    try {
      recents.value = await activeWorkspaceStore().loadRecents(MAX_HISTORY)
    } catch (err) {
      console.error('[recents] failed to load:', err)
      recents.value = []
    }
  }

  // Records that `uuid` was just opened: moves it to the front and caps the history.
  // Saved without waiting; the store ignores a page it doesn't have.
  function recordOpen(uuid: string) {
    recents.value = [uuid, ...recents.value.filter((u) => u !== uuid)].slice(0, MAX_HISTORY)
    writeInBackground('recents', (store) => store.recordOpen(uuid, MAX_HISTORY))
  }

  return { recents, load, recordOpen }
})
