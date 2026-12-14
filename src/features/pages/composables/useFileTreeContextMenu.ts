import { reactive } from 'vue'
import type { PageNode } from '../model/types'

// App-level singleton for the file-tree context menu. Only one menu is ever open
// at a time, so the state lives at module scope rather than per component: any
// FileTree row opens it via `open()`, and the single <FileTreeContextMenu>
// instance renders from this state and closes it via `close()`. A right-click on
// empty space in the sidebar opens it with no node (`root`), where it only offers
// adding a page or a canvas at the top of the tree.

interface Anchor { top: number, left: number, bottom: number, right: number }

// The sidebar list a row belongs to. A page can be in all three at once.
export type MenuList = 'tree' | 'favourites' | 'recents'

interface ContextMenuState {
  node: PageNode | null            // node the menu is open for (null = closed, or root)
  list: MenuList                   // list holding the row that opened it
  root: boolean                    // open for empty sidebar space rather than a node
  anchor: Anchor                   // viewport rect of the button that opened it
  top: number                      // resolved menu position (set by the component
  left: number                     // after it measures itself and fits to screen)
}

const state = reactive<ContextMenuState>({
  node: null,
  list: 'tree',
  root: false,
  anchor: { top: 0, left: 0, bottom: 0, right: 0 },
  top: 0,
  left: 0,
})

// Whether the menu is open for `node`'s row in `list`.
function isOpenFor(node: PageNode, list: MenuList): boolean {
  return state.node?.uuid === node.uuid && state.list === list
}

// Open the menu for `node`, anchored to the element that was clicked. Clicking
// the same row's trigger again toggles it closed.
function open(event: MouseEvent, node: PageNode, list: MenuList) {
  if (isOpenFor(node, list)) {
    state.node = null
    return
  }
  const r = (event.currentTarget as HTMLElement).getBoundingClientRect()
  state.anchor = { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
  // Provisional position (top-left at the button); the component refines it.
  state.top = r.top
  state.left = r.left
  state.root = false
  state.list = list
  state.node = node
}

// Open the menu for `node` at the mouse cursor (right-click on a row) or finger. Uses a
// zero-size anchor at the cursor, so the menu opens down-right from it and flips
// up/left at the screen edges. Unlike `open()` it never toggles: right-clicking
// again (same row or another) just moves the menu to the new spot.
function openAt({ clientX: x, clientY: y }: Pick<MouseEvent, 'clientX' | 'clientY'>, node: PageNode, list: MenuList) {
  state.anchor = { top: y, left: x, bottom: y, right: x }
  state.top = y
  state.left = x
  state.root = false
  state.list = list
  state.node = node
}

// Open the root menu at the mouse cursor (right-click on empty sidebar space).
// Placed like `openAt()`.
function openRootAt(event: MouseEvent) {
  const x = event.clientX
  const y = event.clientY
  state.anchor = { top: y, left: x, bottom: y, right: x }
  state.top = y
  state.left = x
  state.node = null
  state.root = true
}

function close() {
  state.node = null
  state.root = false
}

export function useFileTreeContextMenu() {
  return { state, isOpenFor, open, openAt, openRootAt, close }
}
