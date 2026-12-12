// ------------------------------------------------------------------------------
// Pages marked as favourite, in the order they were added, as a list of page uuids.
//
// Persisted per workspace in <root>/.yane/favourites.json. There is no limit to how
// many there can be. A missing or damaged file yields an empty list, which the next
// change writes over it.
//
// Pages come from the tree (see useFileStore). A uuid that isn't in it is only left
// out of the sidebar, not dropped from the list: the tree may have failed to load.
// Deleting a page does drop it (see deleteNode).
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { currentNotesRoot } from '@/features/workspace'
import { readFavourites, writeFavourites } from '@/features/pages/persistence'

export const useFavouritesStore = defineStore('favourites', () => {
  const favourites = ref<string[]>([])
  const lookup = computed(() => new Set(favourites.value))

  // The workspace the list was loaded from (null outside Tauri), undefined before
  // the first load. While a switch is under way the active workspace is already the
  // next one, and saving then would put this list into its file.
  let loadedRoot: string | null | undefined

  // Called at startup and whenever the workspace changes (see App.vue).
  async function load() {
    const root = currentNotesRoot()
    const saved = await readFavourites()
    // Switched again while reading: the load for that workspace fills the list.
    if (currentNotesRoot() !== root) return
    favourites.value = saved ?? []
    loadedRoot = root
  }

  function isFavourite(uuid: string): boolean {
    return lookup.value.has(uuid)
  }

  // Fire-and-forget: outside Tauri the write is a no-op, so the list still works in
  // memory for the session.
  function apply(next: string[]) {
    if (currentNotesRoot() !== loadedRoot) return
    favourites.value = next
    writeFavourites(next).catch((err) => console.error('Failed to save favourites.json', err))
  }

  // Adds the page at the end of the list, or removes it when it's already there.
  function toggle(uuid: string) {
    if (isFavourite(uuid)) removePages([uuid])
    else apply([...favourites.value, uuid])
  }

  // Removes pages from the list. Writes nothing when none of them is a favourite.
  function removePages(uuids: Iterable<string>) {
    const removed = new Set(uuids)
    const next = favourites.value.filter((uuid) => !removed.has(uuid))
    if (next.length !== favourites.value.length) apply(next)
  }

  return { favourites, load, isFavourite, toggle, removePages }
})
