import { describe, expect, it } from 'vitest'
import { collectSrcRefs, replaceSrcRefs } from './boardRefs'

const doc = JSON.stringify({
  type: 'doc',
  content: [
    { type: 'whiteboardBlock', attrs: { src: 'board-1' } },
    { type: 'callout', attrs: { emoji: '💡' }, content: [{ type: 'image', attrs: { src: 'photo.webp', width: 300 } }] },
    { type: 'whiteboardBlock', attrs: { src: '' } },
    { type: 'paragraph', content: [{ type: 'text', text: 'src' }] },
  ],
})

describe('collectSrcRefs', () => {
  it('finds every non-empty attrs.src, at any depth', () => {
    expect(collectSrcRefs(doc)).toEqual(new Set(['board-1', 'photo.webp']))
  })

  it('throws for a body that is not JSON', () => {
    expect(() => collectSrcRefs('{ nope')).toThrow()
  })
})

describe('replaceSrcRefs', () => {
  it('replaces only the refs it is given, leaving everything else as it was', () => {
    const next = JSON.parse(replaceSrcRefs(doc, new Map([['board-1', 'board-2'], ['unused', 'x']])))
    const before = JSON.parse(doc)
    before.content[0].attrs.src = 'board-2'
    expect(next).toEqual(before)
  })
})
