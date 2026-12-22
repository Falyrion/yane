// -----------------------------------------------------------------------
// Page links
//
// Which pages each page references, saved in <root>/.yane/graph.json:
//   { "version": 1, "links": { "<source uuid>": ["<target uuid>", ...] } }
//
// It's grouped by source, as a page's save replaces its own list and nothing else.
// A list is sorted and holds each target once, so two lists are easy to compare, and
// a page that references nothing has no entry. Titles, icons and types aren't kept
// here, as the page tree already has them.
//
// The functions below return the same object when nothing changed, which is how the
// store knows it can skip the write.
// -----------------------------------------------------------------------

export const GRAPH_VERSION = 1

export type PageLinks = Record<string, string[]>

// The list a page should have: sorted, each target once, without empty targets or
// the page itself.
function normalized(source: string, targets: Iterable<string>): string[] {
  return [...new Set(targets)].filter((target) => target && target !== source).sort()
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i])

// The links with `source`'s list replaced by `targets`.
export function withPageLinks(links: PageLinks, source: string, targets: Iterable<string>): PageLinks {
  const next = normalized(source, targets)
  if (sameList(links[source] ?? [], next)) return links

  const { [source]: _, ...others } = links
  return next.length > 0 ? { ...others, [source]: next } : others
}

// The links with these pages gone, both their own entries and from every other list.
export function withoutPages(links: PageLinks, uuids: Iterable<string>): PageLinks {
  const removed = new Set(uuids)
  const next: PageLinks = {}
  let changed = false

  for (const [source, targets] of Object.entries(links)) {
    if (removed.has(source)) {
      changed = true
      continue
    }
    const kept = targets.filter((target) => !removed.has(target))
    if (kept.length !== targets.length) changed = true
    if (kept.length > 0) next[source] = kept
  }
  return changed ? next : links
}

// Parse a stored graph.json. Returns null for anything that isn't a well-formed file
// of the version this build understands.
export function parseGraph(raw: string): PageLinks | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null

  const { version, links } = parsed as { version?: unknown, links?: unknown }
  if (version !== GRAPH_VERSION) return null
  if (!links || typeof links !== 'object' || Array.isArray(links)) return null

  const isList = (list: unknown) => Array.isArray(list) && list.every((target) => typeof target === 'string')
  return Object.values(links).every(isList) ? (links as PageLinks) : null
}

export function serializeGraph(links: PageLinks): string {
  return JSON.stringify({ version: GRAPH_VERSION, links }, null, 2)
}
