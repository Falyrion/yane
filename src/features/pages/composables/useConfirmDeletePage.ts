import { reactive } from 'vue'
import type { PageNode } from '../model/types'

// App-level singleton for the "Delete page?" dialog. Every way of deleting a page goes
// through useDeletePage, which asks here and waits for the answer; the one
// <DeletePageDialog> (mounted in App.vue) shows the question and gives the answer.

interface ConfirmState {
  page: PageNode | null // the page being asked about (null = no dialog)
  subPages: number // how many pages are nested under it, at every depth
}

const state = reactive<ConfirmState>({ page: null, subPages: 0 })
let settle: ((confirmed: boolean) => void) | null = null

// Every page nested under `node`, however deep, since deleting it deletes them all.
export function countSubPages(node: PageNode): number {
  return (node.children ?? []).reduce((sum, child) => sum + 1 + countSubPages(child), 0)
}

// Shows the dialog for `page`, and resolves true if the user confirms. Asking again
// while it's open answers the earlier question with no.
function ask(page: PageNode): Promise<boolean> {
  settle?.(false)
  state.page = page
  state.subPages = countSubPages(page)
  return new Promise((resolve) => {
    settle = resolve
  })
}

function answer(confirmed: boolean) {
  const resolve = settle
  settle = null
  state.page = null
  resolve?.(confirmed)
}

export function useConfirmDeletePage() {
  return { state, ask, answer }
}
