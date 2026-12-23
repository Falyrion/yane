// The page tree as a flat list, for finding pages by title.

import type { PageNode, PageType } from '@/features/pages/model/types'

export interface FlatPage {
  uuid: string
  type: PageType
  title: string
  icon?: string
  // The titles of its ancestors, root first. Tells pages with the same name apart.
  path: string[]
}

// Every page in the order the tree shows them. Pages without a title are called `untitled`.
export function flattenPages(pages: PageNode[], untitled: string): FlatPage[] {
  const out: FlatPage[] = []
  const walk = (nodes: PageNode[], path: string[]) => {
    for (const node of nodes) {
      const title = node.title || untitled
      out.push({ uuid: node.uuid, type: node.type, title, icon: node.icon, path })
      if (node.children?.length) walk(node.children, [...path, title])
    }
  }
  walk(pages, [])
  return out
}
