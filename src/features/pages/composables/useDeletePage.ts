import { useFilesStore } from '../stores/useFileStore'
import { useTabsStore } from '../stores/useTabsStore'
import { useConfirmDeletePage } from './useConfirmDeletePage'
import type { PageNode } from '../model/types'

// True when `uuid` is `node` itself or any node in its subtree.
function subtreeContains(node: PageNode, uuid: string): boolean {
  if (node.uuid === uuid) return true
  return node.children?.some((child) => subtreeContains(child, uuid)) ?? false
}

// Deletes a page once the user confirms it in the dialog. This removes all of its
// sub-pages too; affected files are removed from disk by the store. Tabs showing any
// of them close, and if the page on screen is one, another tab or the home page takes
// its place. Resolves whether it deleted.
export function useDeletePage() {
  const filesStore = useFilesStore()
  const tabsStore = useTabsStore()
  const { ask } = useConfirmDeletePage()

  return async function deletePage(uuid: string): Promise<boolean> {
    const asked = filesStore.findPage(uuid)
    if (!asked || !(await ask(asked))) return false

    // The tree may have changed while the dialog was open.
    const node = filesStore.findPage(uuid)
    if (!node) return false

    filesStore.deleteNode(uuid)
    void tabsStore.closePages((page) => subtreeContains(node, page))
    return true
  }
}
