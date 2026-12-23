// Searching the pages of MemoryWorkspaceStore. A simple stand-in for the desktop's full-text
// index (src-tauri/src/search.rs) that reads every page on each search: words match by their
// beginning whatever their case and accents, a page needs every word typed, and hits in the
// title come first.
//
// It only knows the text that is written in a page. What the desktop also reads out of
// blocks' attributes (equations, diagrams, timelines, the names of PDFs) isn't found.

import type { SearchHit, TextPart } from './workspaceStore'

// How much of a page's content a hit shows, in words, and how many of them come before the
// first word found.
const SNIPPET_WORDS = 16
const WORDS_BEFORE = 4

export interface SearchablePage {
  uuid: string
  title: string
  // The page's body and its embedded boards, as JSON.
  contents: string[]
}

// The text in a note's document or a board's scene, on a new line for every block or item.
function textOf(value: unknown): string {
  if (!value || typeof value !== 'object') return ''
  const node = value as { text?: unknown, content?: unknown, items?: unknown, shapes?: unknown }
  if (typeof node.text === 'string') return node.text
  const children = [node.content, node.items, node.shapes].find(Array.isArray) as unknown[] | undefined
  if (!children) return ''
  // Formatting splits a line into several text nodes, which belong together.
  const inline = Array.isArray(node.content) && children.some((child) => (child as { type?: unknown } | null)?.type === 'text')
  return children.map(textOf).filter(Boolean).join(inline ? '' : '\n')
}

function readText(json: string): string {
  try {
    return textOf(JSON.parse(json))
  } catch {
    return ''
  }
}

interface Word {
  start: number
  end: number
  // Without case and accents.
  folded: string
}

function wordsOf(text: string): Word[] {
  return [...text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    folded: match[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(),
  }))
}

// `text` between two places in it, split into the words found and what is around them.
function split(text: string, words: Word[], isHit: (word: Word) => boolean, from = 0, to = text.length): TextPart[] {
  const parts: TextPart[] = []
  const add = (start: number, end: number, hit: boolean) => {
    if (end > start) parts.push({ text: text.slice(start, end).replace(/\s/g, ' '), hit })
  }
  let at = from
  for (const word of words) {
    if (word.start < from || word.end > to || !isHit(word)) continue
    add(at, word.start, false)
    add(word.start, word.end, true)
    at = word.end
  }
  add(at, to, false)
  return parts
}

function snippet(text: string, words: Word[], isHit: (word: Word) => boolean): TextPart[] {
  const first = Math.max(0, words.findIndex(isHit) - WORDS_BEFORE)
  const last = Math.min(words.length, first + SNIPPET_WORDS) - 1
  const cutBefore = first > 0
  const cutAfter = last < words.length - 1
  return [
    ...(cutBefore ? [{ text: '…', hit: false }] : []),
    ...split(text, words, isHit, cutBefore ? words[first].start : 0, cutAfter ? words[last].end : text.length),
    ...(cutAfter ? [{ text: '…', hit: false }] : []),
  ]
}

export function searchPagesIn(pages: Iterable<SearchablePage>, typed: string, limit: number): SearchHit[] {
  const wanted = wordsOf(typed).map((word) => word.folded)
  if (wanted.length === 0) return []
  const isHit = (word: Word) => wanted.some((start) => word.folded.startsWith(start))

  const inTitle: SearchHit[] = []
  const inContent: SearchHit[] = []
  for (const { uuid, title, contents } of pages) {
    const body = contents.map(readText).filter(Boolean).join('\n')
    const titleWords = wordsOf(title)
    const bodyWords = wordsOf(body)
    const has = (words: Word[], start: string) => words.some((word) => word.folded.startsWith(start))
    if (!wanted.every((start) => has(titleWords, start) || has(bodyWords, start))) continue
    const hit = { uuid, title: split(title, titleWords, isHit), snippet: snippet(body, bodyWords, isHit) }
    ;(titleWords.some(isHit) ? inTitle : inContent).push(hit)
  }
  return [...inTitle, ...inContent].slice(0, limit)
}
