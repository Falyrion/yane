// ------------------------------------------------------------------------------
// Which pages reference which, as the workspace store keeps them (page_links in the
// workspace database). Everything that needs connections (the graph view) reads them
// here. Pages themselves come from the tree (see useFilesStore), so a page with no links
// has no entry here and is still a page.
//
// A page's links are saved with its body (see useContentFile), so this mostly follows
// what was saved. Only syncPageLinks saves links on their own.
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { activeWorkspaceStore } from '@/features/storage'
import { withPageLinks, withoutPages } from '@/features/pages/model/pageLinks'
import type { PageLinks } from '@/features/pages/model/pageLinks'

export const useLinksStore = defineStore('links', () => {
  const links = shallowRef<PageLinks>({})

  // Called at startup and whenever the workspace changes (see App.vue). Links that can't
  // be read leave it empty; they come back as pages are saved and opened.
  async function load() {
    try {
      links.value = await activeWorkspaceStore().loadLinks()
    } catch (err) {
      console.error('[links] failed to load:', err)
      links.value = {}
    }
  }

  // Records what `source` references now that the store has saved it with the page's
  // body. `targets` are pages that exist, as the store keeps no others.
  function recordPageLinks(source: string, targets: Iterable<string>) {
    links.value = withPageLinks(links.value, source, targets)
  }

  // Saves what `source` references on its own, when that isn't what's recorded already.
  // Use syncPageLinks to do this for a page's content. Rejects when the store couldn't
  // save it, leaving the links as they were.
  async function setPageLinks(source: string, targets: Iterable<string>): Promise<void> {
    const list = [...targets]
    if (withPageLinks(links.value, source, list) === links.value) return
    if (await activeWorkspaceStore().savePageLinks(source, list)) recordPageLinks(source, list)
  }

  // Forgets deleted pages, including in the lists of the pages that referenced them. The
  // store drops their links itself as it deletes them.
  function removePages(uuids: Iterable<string>) {
    links.value = withoutPages(links.value, uuids)
  }

  return { links, load, recordPageLinks, setPageLinks, removePages }
})
