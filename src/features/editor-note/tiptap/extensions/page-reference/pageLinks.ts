import type { JSONContent } from '@tiptap/core'

// Every page a note document references, which is what makes it connected to them:
// page reference blocks, and timeline items linked to a page.
export function collectPageLinks(node: JSONContent, links = new Set<string>()): Set<string> {
  const pageId = node.attrs?.pageId
  if (node.type === 'pageReference' && typeof pageId === 'string' && pageId) links.add(pageId)
  if (node.type === 'timelineBlock' && Array.isArray(node.attrs?.items)) {
    for (const item of node.attrs.items) {
      const linked = (item as { pageId?: unknown } | null)?.pageId
      if (typeof linked === 'string' && linked) links.add(linked)
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectPageLinks(child, links)
  }
  return links
}
