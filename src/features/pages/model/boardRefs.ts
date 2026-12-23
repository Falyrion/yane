// -----------------------------------------------------------------------
// Refs in a page body
//
// A block that shows something kept apart from the body (an embedded board, an image,
// a file) names it in its `attrs.src`. Embedded boards are rows of the workspace store,
// keyed by a uuid that is unique across the workspace, so copying a page with its boards
// (into a template, or a page out of one) has to find those refs and give the copies new
// ones. These helpers do it without knowing the editor's node types: a src that isn't a
// board simply has no board to go with it.
// -----------------------------------------------------------------------

type Json = unknown

function walk(node: Json, visit: (attrs: Record<string, unknown>) => void) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  if (!node || typeof node !== 'object') return
  const { attrs } = node as { attrs?: unknown }
  if (attrs && typeof attrs === 'object' && !Array.isArray(attrs)) visit(attrs as Record<string, unknown>)
  for (const value of Object.values(node)) walk(value, visit)
}

// Every string `attrs.src` in the serialized body `content`. Throws when it isn't JSON.
export function collectSrcRefs(content: string): Set<string> {
  const refs = new Set<string>()
  walk(JSON.parse(content), (attrs) => {
    if (typeof attrs.src === 'string' && attrs.src) refs.add(attrs.src)
  })
  return refs
}

// `content` with every `attrs.src` that `replacements` has a key for set to its value.
// Throws when it isn't JSON.
export function replaceSrcRefs(content: string, replacements: ReadonlyMap<string, string>): string {
  const body: Json = JSON.parse(content)
  walk(body, (attrs) => {
    const next = typeof attrs.src === 'string' ? replacements.get(attrs.src) : undefined
    if (next !== undefined) attrs.src = next
  })
  return JSON.stringify(body)
}
