// ------------------------------------------------------------------------------
// Recently opened pages, most-recent-first, as a list of page uuids.
//
// Persisted per workspace in <root>/.yane/recents.json (next to index.json /
// settings.json), read and written through persistence.ts. This is UI-only
// navigation history, so it is kept in its own file rather than in index.json
// (the source of truth for structure), a missing/corrupt recents.json simply
// yields an empty list, with no risk to the page tree.
//
// The editor host records an open whenever a page is shown (see EditorHost.vue); the
// sidebar renders the first few that still exist in the tree (see Sidebar.vue).
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { ref } from 'vue'
import { readRecents, writeRecents } from '@/features/pages/persistence'

// How many opens we remember. The sidebar shows far fewer, but keeping a deeper
// history means deleting/renaming a few pages won't immediately shrink the
// visible list.
const MAX_HISTORY = 30

export const useRecentsStore = defineStore('recents', () => {
  const recents = ref<string[]>([])

  // Load the current workspace's list from recents.json into the reactive ref.
  // Called at startup and whenever the workspace changes (see App.vue). A missing
  // file (or browser dev) leaves the list empty. readRecents resolves the path
  // under the active notes root, so this reflects whichever workspace is current.
  async function load() {
    recents.value = (await readRecents()) ?? []
  }

  // Record that `uuid` was just opened: move it to the front (dedup) and cap the
  // history. Persisted to recents.json fire-and-forget (outside Tauri the write is
  // a no-op, so the list still works in memory for the session).
  function recordOpen(uuid: string) {
    recents.value = [uuid, ...recents.value.filter((u) => u !== uuid)].slice(0, MAX_HISTORY)
    writeRecents(recents.value).catch((err) => console.error('Failed to save recents.json', err))
  }

  return { recents, load, recordOpen }
})
