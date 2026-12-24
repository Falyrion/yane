// ------------------------------------------------------------------------------
// Pages marked as favourite, in the order they were added, as a list of page uuids.
//
// Kept in the workspace store (favourites in the workspace database), each with a sort
// key that orders the list. There is no limit to how many there can be. A list that
// can't be read is empty, and the next change adds to the stored one.
//
// Pages come from the tree (see useFilesStore). A uuid that isn't in it is only left
// out of the sidebar, not dropped from the list: the tree may have failed to load.
// Deleting a page drops it (see deleteNode); the store drops its favourite itself.
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { activeWorkspaceStore, sortKeyBetween, writeInBackground, type Favourite } from '@/features/storage'
import { currentNotesRoot } from '@/features/workspace'

export const useFavouritesStore = defineStore('favourites', () => {
  const rows = ref<Favourite[]>([])
  const favourites = computed(() => rows.value.map((row) => row.uuid))
  const lookup = computed(() => new Set(favourites.value))

  // The workspace the list was loaded from (null in the browser demo), undefined before
  // the first load. While a switch is under way the active workspace is already the next
  // one, and saving then would put a page of this one into its list.
  let loadedRoot: string | null | undefined

  // Called at startup and whenever the workspace changes (see App.vue).
  async function load() {
    const root = currentNotesRoot()
    let saved: Favourite[] = []
    try {
      saved = await activeWorkspaceStore().loadFavourites()
    } catch (err) {
      console.error('[favourites] failed to load:', err)
    }
    // Switched again while reading: the load for that workspace fills the list.
    if (currentNotesRoot() !== root) return
    rows.value = saved
    loadedRoot = root
  }

  function isFavourite(uuid: string): boolean {
    return lookup.value.has(uuid)
  }

  // Adds the page at the end of the list, or removes it when it's already there. Saved
  // without waiting; the list shows the change at once.
  function toggle(uuid: string) {
    if (currentNotesRoot() !== loadedRoot) return

    if (isFavourite(uuid)) {
      rows.value = rows.value.filter((row) => row.uuid !== uuid)
      writeInBackground('favourites', (store) => store.removeFavourite(uuid))
      return
    }

    const sortKey = sortKeyBetween(rows.value.at(-1)?.sortKey ?? null, null)
    rows.value = [...rows.value, { uuid, sortKey }]
    writeInBackground('favourites', (store) => store.addFavourite(uuid, sortKey))
  }

  // Forgets deleted pages. The store drops their favourites itself as it deletes them.
  function removePages(uuids: Iterable<string>) {
    const removed = new Set(uuids)
    if (rows.value.some((row) => removed.has(row.uuid))) {
      rows.value = rows.value.filter((row) => !removed.has(row.uuid))
    }
  }

  return { favourites, load, isFavourite, toggle, removePages }
})
