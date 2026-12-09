import { useFilesStore } from '@/features/pages/stores/useFileStore'
import { useLinksStore } from '@/features/pages/stores/useLinksStore'

// Records what a page's content references, given the targets of its reference blocks.
//
// A note keeps its block after the page it points at is deleted, so targets that are
// gone are dropped here, or the note's next save would add them back. A page that's
// gone itself is skipped, which covers a save or an open that finishes after a delete.
//
// Never rejects. The content is what matters, so a graph.json that couldn't be written
// mustn't fail a save or call off a workspace switch. It's put right the next time
// links change, or when the page is next opened.
export async function syncPageLinks(uuid: string, targets: Iterable<string>): Promise<void> {
  const files = useFilesStore()
  if (!files.findPage(uuid)) return

  const existing = [...targets].filter((target) => files.findPage(target))
  try {
    await useLinksStore().setPageLinks(uuid, existing)
  } catch (err) {
    console.error('Failed to save graph.json', err)
  }
}
