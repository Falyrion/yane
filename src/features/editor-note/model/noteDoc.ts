import type { JSONContent } from '@tiptap/core'
import type { Schema } from '@tiptap/pm/model'
import { NOTE_INITIAL_CONTENT } from '@/features/pages'
import { wrapBlockPageReferences } from '@/features/editor-note/tiptap/extensions/page-reference/wrapBlockPageReferences'

// The canonical empty note: a document with a single empty paragraph.
export const EMPTY_DOC_JSON = NOTE_INITIAL_CONTENT
const EMPTY_DOC = JSON.parse(EMPTY_DOC_JSON) as JSONContent

// Whether a parsed content.json is a TipTap document.
export function isNoteDoc(value: unknown): boolean {
  return !!value && typeof value === 'object' && (value as JSONContent).type === 'doc'
}

// Parse a stored doc string into a document object for the editor. Any falsy or
// malformed input falls back to the empty document, so a bad value never crashes
// the editor. Only for display: the file itself is checked when it loads (see
// isNoteDoc), and nothing that deletes or overwrites may rely on this fallback.
// Page references saved while they were blocks are moved into a paragraph (see
// wrapBlockPageReferences).
export function parseDoc(raw: string | null | undefined): JSONContent {
  if (!raw) return EMPTY_DOC
  try {
    return wrapBlockPageReferences(JSON.parse(raw) as JSONContent)
  } catch {
    return EMPTY_DOC
  }
}

type Attrs = Record<string, unknown>
type AttrSpecs = Record<string, { default?: unknown }> | null | undefined

// Leaves out attributes at their default, which loading fills back in. A null over
// another default has to stay: a link's `target` defaults to "_blank", so without its
// null it would load as "_blank".
function withoutDefaultAttrs<T extends { attrs?: Attrs }>(item: T, specs: AttrSpecs): T {
  const { attrs, ...rest } = item
  const kept = Object.entries(attrs ?? {}).filter(([name, value]) => value !== specs?.[name]?.default)
  return (kept.length > 0 ? { ...item, attrs: Object.fromEntries(kept) } : rest) as T
}

function compactNode(node: JSONContent, schema: Schema): JSONContent {
  const compact = withoutDefaultAttrs(node, node.type ? schema.nodes[node.type]?.spec.attrs : null)
  if (node.marks) {
    compact.marks = node.marks.map((mark) => withoutDefaultAttrs(mark, schema.marks[mark.type]?.spec.attrs))
  }
  if (node.content) compact.content = node.content.map((child) => compactNode(child, schema))
  return compact
}

// The text saved for a document, leaving out what loading fills back in. The result
// is a new object, as getJSON's nodes share their attrs with the live document.
export function serializeDoc(doc: JSONContent, schema: Schema): string {
  return JSON.stringify(compactNode(doc, schema))
}
