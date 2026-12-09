import { isStoredPdfRef } from '@/features/media'
import type { JSONContent } from '@tiptap/core'

// Every stored PDF a note document uses, which is what cleanup has to keep.
export function collectPdfRefs(node: JSONContent, refs = new Set<string>()): Set<string> {
  const src = node.attrs?.src
  if (node.type === 'pdfBlock' && typeof src === 'string' && isStoredPdfRef(src)) refs.add(src)
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectPdfRefs(child, refs)
  }
  return refs
}
