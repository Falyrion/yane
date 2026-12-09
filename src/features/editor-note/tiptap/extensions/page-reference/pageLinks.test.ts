import { describe, expect, it } from 'vitest'
import { collectPageLinks } from './pageLinks'

const reference = (pageId: unknown) => ({ type: 'pageReference', attrs: { pageId } })

describe('collectPageLinks in a note', () => {
  it('finds references at any depth', () => {
    const doc = {
      type: 'doc',
      content: [
        reference('top'),
        { type: 'bulletList', content: [{ type: 'listItem', content: [reference('nested')] }] },
      ],
    }
    expect([...collectPageLinks(doc)].sort()).toEqual(['nested', 'top'])
  })

  it('counts two blocks pointing at the same page once', () => {
    const doc = { type: 'doc', content: [reference('a'), reference('a')] }
    expect([...collectPageLinks(doc)]).toEqual(['a'])
  })

  it('counts timeline items linked to a page', () => {
    const timeline = {
      type: 'timelineBlock',
      attrs: { items: [{ id: '1', pageId: 'linked' }, { id: '2' }, { id: '3', pageId: '' }, null] },
    }
    const doc = { type: 'doc', content: [reference('a'), timeline] }
    expect([...collectPageLinks(doc)].sort()).toEqual(['a', 'linked'])
  })

  it('skips a block with no target', () => {
    const doc = { type: 'doc', content: [reference(null), reference(''), { type: 'pageReference' }] }
    expect(collectPageLinks(doc).size).toBe(0)
  })

  it('only counts reference blocks', () => {
    const doc = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { pageId: 'a' } }, { type: 'whiteboardBlock', attrs: { src: 'b' } }],
    }
    expect(collectPageLinks(doc).size).toBe(0)
  })
})
