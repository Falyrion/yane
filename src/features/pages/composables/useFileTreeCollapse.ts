// ------------------------------------------------------------------------------
// App-level singleton for the sidebar file tree's collapsed folders. Lives at
// module scope (not per component) so required all components can access it.
// This includes FileTree (which renders and toggles it) and other parts of the
// app (e.g. the context menu, after creating a folder).
// ------------------------------------------------------------------------------

import { reactive } from 'vue'
import type { PageNode } from '../model/types'

// uuids of pages that are currently collapsed (their children hidden).
const collapsed = reactive(new Set<string>())

function toggle(uuid: string) {
  if (collapsed.has(uuid)) collapsed.delete(uuid)
  else collapsed.add(uuid)
}

function expand(uuid: string) {
  collapsed.delete(uuid)
}

function collapse(uuid: string) {
  collapsed.add(uuid)
}

// Collapse every page that has children in a freshly loaded tree, discarding any
// previous state. Called from the files store right after it (re)loads
// index.json (at startup, on a workspace switch, and after picking a new folder)
// so every tree opens fully collapsed regardless of when the sidebar mounted
// relative to the load. In-place edits (add/move/delete) don't reload, so they
// never trigger this and the user's expand/collapse toggles survive them.
function collapseAll(nodes: PageNode[]) {
  collapsed.clear()
  const walk = (list: PageNode[]) => {
    for (const node of list) {
      if (node.children && node.children.length) {
        collapsed.add(node.uuid)
        walk(node.children)
      }
    }
  }
  walk(nodes)
}

export function useFileTreeCollapse() {
  return { collapsed, toggle, expand, collapse, collapseAll }
}
