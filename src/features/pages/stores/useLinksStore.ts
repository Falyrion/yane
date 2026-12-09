// ------------------------------------------------------------------------------
// Which pages reference which, from <root>/.yane/graph.json. Everything that
// needs connections reads them here, so nothing has to go through the pages' own
// files for them. Pages themselves come from the tree (see useFileStore), so a page
// with no links has no entry here and is still a page.
//
// The links are replaced as a whole on each change, and only then written.
// ------------------------------------------------------------------------------

import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { readGraph, writeGraph } from '@/features/pages/persistence'
import { withPageLinks, withoutPages } from '@/features/pages/model/pageLinks'
import type { PageLinks } from '@/features/pages/model/pageLinks'

export const useLinksStore = defineStore('links', () => {
  const links = shallowRef<PageLinks>({})

  // Called at startup and whenever the workspace changes (see App.vue). A missing or
  // unusable file leaves it empty, and links return as pages are opened and saved.
  async function load() {
    links.value = (await readGraph()) ?? {}
  }

  async function apply(next: PageLinks) {
    if (next === links.value) return
    links.value = next
    await writeGraph(next)
  }

  // Replaces what `source` references. Pages are saved one at a time, so this is the
  // only change a save can make. Use syncPageLinks to do this for a page's content.
  function setPageLinks(source: string, targets: Iterable<string>): Promise<void> {
    return apply(withPageLinks(links.value, source, targets))
  }

  // Removes deleted pages, including from the lists of the pages that referenced them.
  function removePages(uuids: Iterable<string>): Promise<void> {
    return apply(withoutPages(links.value, uuids))
  }

  return { links, load, setPageLinks, removePages }
})
