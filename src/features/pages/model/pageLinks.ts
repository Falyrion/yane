// -----------------------------------------------------------------------
// Page links
//
// Which pages each page references, as the links store holds them:
//   { "<source uuid>": ["<target uuid>", ...] }
//
// It's grouped by source, as a page's save replaces its own list and nothing else.
// A list is sorted and holds each target once, so two lists are easy to compare, and
// a page that references nothing has no entry. Titles, icons and types aren't kept
// here, as the page tree already has them.
//
// The functions below return the same object when nothing changed, which is how the
// store knows it can skip a save.
// -----------------------------------------------------------------------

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
