import { describe, expect, it } from 'vitest'
import { withPageLinks, withoutPages } from './pageLinks'

describe('withPageLinks', () => {
  it("replaces one page's list and leaves the others alone", () => {
    const links = { a: ['b'], c: ['a'] }
    expect(withPageLinks(links, 'a', ['d'])).toEqual({ a: ['d'], c: ['a'] })
  })

  it('adds a page that had no list', () => {
    expect(withPageLinks({}, 'a', ['b'])).toEqual({ a: ['b'] })
  })

  it('sorts a list and holds each target once', () => {
    expect(withPageLinks({}, 'a', ['c', 'b', 'c'])).toEqual({ a: ['b', 'c'] })
  })

  it('leaves out empty targets and the page itself', () => {
    expect(withPageLinks({}, 'a', ['', 'a', 'b'])).toEqual({ a: ['b'] })
  })

  it('removes the entry of a page that no longer references anything', () => {
    expect(withPageLinks({ a: ['b'] }, 'a', [])).toEqual({})
  })

  it('comes back as the same object when nothing changed', () => {
    const links = { a: ['b', 'c'] }
    expect(withPageLinks(links, 'a', ['c', 'b', 'b'])).toBe(links)
    expect(withPageLinks(links, 'z', [])).toBe(links)
    expect(withPageLinks(links, 'z', ['z'])).toBe(links)
  })

  it("doesn't change the links it was given", () => {
    const links = { a: ['b'] }
    withPageLinks(links, 'a', ['c'])
    expect(links).toEqual({ a: ['b'] })
  })
})

describe('withoutPages', () => {
  it("removes a page's own entry", () => {
    expect(withoutPages({ a: ['b'], c: ['d'] }, ['a'])).toEqual({ c: ['d'] })
  })

  it('removes a page from the lists of pages that reference it', () => {
    expect(withoutPages({ a: ['b', 'c'], d: ['b', 'e'] }, ['b'])).toEqual({ a: ['c'], d: ['e'] })
  })

  it('removes an entry whose last target went', () => {
    expect(withoutPages({ a: ['b'] }, ['b'])).toEqual({})
  })

  it('removes several pages at once', () => {
    expect(withoutPages({ a: ['b', 'c'], b: ['a'], c: ['a'] }, ['b', 'c'])).toEqual({})
  })

  it('comes back as the same object when nothing changed', () => {
    const links = { a: ['b'] }
    expect(withoutPages(links, ['z'])).toBe(links)
    expect(withoutPages(links, [])).toBe(links)
  })
})
