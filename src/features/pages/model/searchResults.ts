// What the search dialog lists: pages whose title has what was typed, which are known at
// once, together with what the workspace's index found (see searchPages in the store).

import { findWords, typedWords } from '@/shared/searchWords'
import type { SearchHit, TextPart } from '@/features/storage'
import type { FlatPage } from '@/features/pages/model/pageList'

export interface SearchResult {
  uuid: string
  type: FlatPage['type']
  icon?: string
  path: string[]
  title: TextPart[]
  // A part of the page's content. Empty when the index hasn't found the page.
  snippet: TextPart[]
  // Everything typed is in its title, so it is likely the page itself that is looked for,
  // rather than a place in it.
  inTitle: boolean
}

// `text` split at every place that has `typed` in it, whatever the case.
export function markTyped(text: string, typed: string): TextPart[] {
  const lower = text.toLowerCase()
  const wanted = typed.toLowerCase()
  // A few letters change their length in lower case, and places in one text wouldn't be
  // those in the other.
  if (!wanted || lower.length !== text.length) return [{ text, hit: false }]

  const parts: TextPart[] = []
  let at = 0
  for (let next = lower.indexOf(wanted); next !== -1; next = lower.indexOf(wanted, at)) {
    if (next > at) parts.push({ text: text.slice(at, next), hit: false })
    at = next + wanted.length
    parts.push({ text: text.slice(next, at), hit: true })
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false })
  return parts
}

export const plainResult = (page: FlatPage): SearchResult => ({
  uuid: page.uuid,
  type: page.type,
  icon: page.icon,
  path: page.path,
  title: [{ text: page.title, hit: false }],
  snippet: [],
  inTitle: false,
})

// How many title matches come before what only the index found, so they leave room for it.
const TITLES_FIRST = 20

// The results for `typed`, at most `limit`:
//  1. pages with it anywhere in their title, in the order of the tree. The index only finds
//     words by their beginning.
//  2. what else the index found, best first.
//  3. the title matches that are too many to come first.
//  4. pages below one with it in its title.
export function searchResults(pages: FlatPage[], typed: string, hits: SearchHit[], limit: number): SearchResult[] {
  const wanted = typed.trim().toLowerCase()
  const has = (title: string) => title.toLowerCase().includes(wanted)
  const byUuid = new Map(pages.map((page) => [page.uuid, page]))
  const hitByUuid = new Map(hits.map((hit) => [hit.uuid, hit]))

  const inTitle: SearchResult[] = []
  const below: SearchResult[] = []
  for (const page of pages) {
    if (has(page.title)) {
      inTitle.push({ ...plainResult(page), title: markTyped(page.title, wanted), snippet: hitByUuid.get(page.uuid)?.snippet ?? [], inTitle: true })
    } else if (!hitByUuid.has(page.uuid) && page.path.some(has)) {
      below.push(plainResult(page))
    }
  }

  const words = typedWords(typed)
  const inContent: SearchResult[] = []
  for (const hit of hits) {
    // Not in the tree when it was deleted since the search.
    const page = byUuid.get(hit.uuid)
    if (!page || has(page.title)) continue
    // A page without a title has nothing to mark, but a name in the list.
    const title = hit.title.length > 0 ? hit.title : plainResult(page).title
    inContent.push({ ...plainResult(page), title, snippet: hit.snippet, inTitle: findWords(page.title, words).count === words.length })
  }

  return [...inTitle.slice(0, TITLES_FIRST), ...inContent, ...inTitle.slice(TITLES_FIRST), ...below].slice(0, limit)
}
