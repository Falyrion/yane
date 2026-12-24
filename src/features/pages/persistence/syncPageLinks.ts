import { useFilesStore } from '@/features/pages/stores/useFilesStore'
import { useLinksStore } from '@/features/pages/stores/useLinksStore'

// The targets that are pages in the tree. A note keeps its reference block after the page
// it points at is deleted, and such a target is no longer a link.
export function existingTargets(targets: Iterable<string>): string[] {
  const files = useFilesStore()
  return [...targets].filter((target) => files.findPage(target))
}

// Saves what a page references, given the targets of its reference blocks, apart from a
// save of its body (which saves its links along, see useContentFile). That's for a page
// whose links can only be worked out later: the pages an import made, which may link to
// each other, and a page opened for the first time after it was made from a template.
// When the links are as recorded already, nothing is written, so this can run on every
// open. A page that's gone itself is skipped, which covers an open that finishes after a
// delete.
//
// Never rejects. The content is what matters, so links that couldn't be saved mustn't
// fail an open or an import. They're put right the next time the page is saved or opened.
export async function syncPageLinks(uuid: string, targets: Iterable<string>): Promise<void> {
  if (!useFilesStore().findPage(uuid)) return

  try {
    await useLinksStore().setPageLinks(uuid, existingTargets(targets))
  } catch (err) {
    console.error(`[links] failed to save the links of ${uuid}:`, err)
  }
}
