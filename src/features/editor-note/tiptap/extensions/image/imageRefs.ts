import { isStoredImageRef } from '@/features/media'
import type { JSONContent } from '@tiptap/core'

// Every stored image a note document uses, which is what cleanup has to keep.
export function collectImageRefs(node: JSONContent, refs = new Set<string>()): Set<string> {
  const src = node.attrs?.src
  if (node.type === 'image' && typeof src === 'string' && isStoredImageRef(src)) refs.add(src)
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectImageRefs(child, refs)
  }
  return refs
}
