import { describe, expect, it } from 'vitest'
import type { SearchHit } from '@/features/storage'
import type { PageNode } from './types'
import { flattenPages } from './pageList'
import { markTyped, searchResults } from './searchResults'

const page = (uuid: string, title: string, children: PageNode[] = []): PageNode => ({ uuid, type: 'note', title, children }) as PageNode

const PAGES = flattenPages([
  page('work', 'Work', [page('plan', 'Project plan'), page('log', 'Logbook')]),
  page('note', 'My notebook'),
  page('blank', ''),
], 'Untitled')

const hit = (uuid: string, title: string): SearchHit => ({
  uuid,
  title: title ? [{ text: title, hit: false }] : [],
  snippet: [{ text: `from ${uuid}`, hit: true }],
})

const uuids = (typed: string, hits: SearchHit[] = [], limit = 25) => searchResults(PAGES, typed, hits, limit).map((result) => result.uuid)

describe('flattenPages', () => {
  it('lists pages in tree order with their path, and names those without a title', () => {
    expect(PAGES.map((p) => [p.uuid, p.title, p.path])).toEqual([
      ['work', 'Work', []], ['plan', 'Project plan', ['Work']], ['log', 'Logbook', ['Work']],
      ['note', 'My notebook', []], ['blank', 'Untitled', []],
    ])
  })
})

describe('searchResults', () => {
  it('lists title matches anywhere in a word, then hits of the index, then pages below a match', () => {
    expect(uuids('book')).toEqual(['log', 'note'])
    expect(uuids('work', [hit('note', 'My notebook')])).toEqual(['work', 'note', 'plan', 'log'])
  })

  it('lists a page once, with the snippet the index has for it', () => {
    const results = searchResults(PAGES, 'book', [hit('note', 'My notebook')], 25)
    expect(results.map((result) => result.uuid)).toEqual(['log', 'note'])
    expect(results[0].snippet).toEqual([])
    expect(results[1].snippet).toEqual([{ text: 'from note', hit: true }])
    expect(results[1].title).toEqual([{ text: 'My note', hit: false }, { text: 'book', hit: true }])
  })

  it('leaves out hits that are gone from the tree and names those without a title', () => {
    const results = searchResults(PAGES, 'words', [hit('gone', 'Gone'), hit('blank', '')], 25)
    expect(results.map((result) => result.title)).toEqual([[{ text: 'Untitled', hit: false }]])
  })

  it('tells which pages have everything typed in their title', () => {
    const inTitle = (typed: string, hits: SearchHit[]) =>
      searchResults(PAGES, typed, hits, 25).filter((result) => result.inTitle).map((result) => result.uuid)
    expect(inTitle('book', [hit('plan', 'Project plan')])).toEqual(['log', 'note'])
    expect(inTitle('plan proj', [hit('plan', 'Project plan'), hit('log', 'Logbook')])).toEqual(['plan'])
    expect(inTitle('plan budget', [hit('plan', 'Project plan')])).toEqual([])
  })

  it('stops at the limit', () => {
    expect(uuids('o', [], 2)).toEqual(['work', 'plan'])
  })

  it('leaves room for hits in the content when many titles match', () => {
    const many = flattenPages([
      ...Array.from({ length: 60 }, (_, i) => page(`m${i}`, `Meeting ${i}`)),
      page('notes', 'Notes'),
    ], 'Untitled')
    const hits = [hit('m30', 'Meeting 30'), hit('notes', 'Notes')]
    const found = searchResults(many, 'meeting', hits, 50).map((result) => result.uuid)
    expect(found).toHaveLength(50)
    expect(new Set(found).size).toBe(50)
    expect(found.slice(19, 22)).toEqual(['m19', 'notes', 'm20'])

    // Without any, the titles just go on.
    expect(searchResults(many, 'meeting', [], 50)[20].uuid).toBe('m20')
  })
})

describe('markTyped', () => {
  it('marks every place, whatever the case', () => {
    expect(markTyped('Banana', 'AN')).toEqual([
      { text: 'B', hit: false }, { text: 'an', hit: true }, { text: 'an', hit: true }, { text: 'a', hit: false },
    ])
    expect(markTyped('Plain', 'x')).toEqual([{ text: 'Plain', hit: false }])
  })

  it('marks nothing when lower case moves the letters', () => {
    expect(markTyped('İstanbul plan', 'plan')).toEqual([{ text: 'İstanbul plan', hit: false }])
  })
})
