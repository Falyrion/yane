import type { JSONContent } from '@tiptap/core'

// The nodes whose content is inline, where a page reference belongs.
const INLINE_CONTAINERS = new Set(['paragraph', 'heading'])

// Page references used to be blocks, so notes saved back then hold them directly
// in a block container (the doc, a list item, a callout, a table cell, ...). Now
// that they are inline, ProseMirror refuses edits around such a reference (Enter,
// Backspace across it), so each one is moved into a paragraph of its own, which
// looks the same as the old block. Returns the same object when nothing needed
// moving, and running it on an already moved document changes nothing; the new
// shape is written with the note's next save.
export function wrapBlockPageReferences(node: JSONContent): JSONContent {
  if (!Array.isArray(node.content)) return node

  const inlineParent = INLINE_CONTAINERS.has(node.type ?? '')
  let changed = false
  const content = node.content.map((child) => {
    if (child.type === 'pageReference') {
      if (inlineParent) return child
      changed = true
      return { type: 'paragraph', content: [child] }
    }
    const wrapped = wrapBlockPageReferences(child)
    if (wrapped !== child) changed = true
    return wrapped
  })

  return changed ? { ...node, content } : node
}
