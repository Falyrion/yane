import { isStoredHtmlRef } from '@/features/media'
import type { JSONContent } from '@tiptap/core'

// Every stored HTML file a note document uses, which is what cleanup has to keep.
export function collectHtmlRefs(node: JSONContent, refs = new Set<string>()): Set<string> {
  const src = node.attrs?.src
  if (node.type === 'htmlBlock' && isStoredHtmlRef(src)) refs.add(src)
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectHtmlRefs(child, refs)
  }
  return refs
}
