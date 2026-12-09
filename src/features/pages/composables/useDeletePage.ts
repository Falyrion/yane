import { useRouter } from 'vue-router'
import { useFilesStore } from '../stores/useFileStore'
import { useConfirmDeletePage } from './useConfirmDeletePage'
import type { PageNode } from '../model/types'

// True when `uuid` is `node` itself or any node in its subtree.
function subtreeContains(node: PageNode, uuid: string): boolean {
  if (node.uuid === uuid) return true
  return node.children?.some((child) => subtreeContains(child, uuid)) ?? false
}

// Deletes a page once the user confirms it in the dialog. This removes all of its
// sub-pages too; affected files are removed from disk by the store. If the page
// currently open in the editor is the one being deleted (or lives inside it), send the
// editor back to "/" so it isn't left showing a gone page. Resolves whether it deleted.
export function useDeletePage() {
  const filesStore = useFilesStore()
  const router = useRouter()
  const { ask } = useConfirmDeletePage()

  return async function deletePage(uuid: string): Promise<boolean> {
    const asked = filesStore.findPage(uuid)
    if (!asked || !(await ask(asked))) return false

    // The tree may have changed while the dialog was open.
    const node = filesStore.findPage(uuid)
    if (!node) return false

    const openUuid = router.currentRoute.value.params.uuid
    const deletingOpenPage = typeof openUuid === 'string' && subtreeContains(node, openUuid)

    filesStore.deleteNode(uuid)
    if (deletingOpenPage) router.push('/')
    return true
  }
}
