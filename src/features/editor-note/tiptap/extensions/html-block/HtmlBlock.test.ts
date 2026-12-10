import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'

// The node view is a Vue component, which the test runner doesn't load.
vi.mock('./EditorHtmlBlock.vue', () => ({ default: {} }))

import { HtmlBlock } from './HtmlBlock'
import { HTML_BLOCK_DEFAULT_HEIGHT, HTML_BLOCK_MIN_HEIGHT, htmlBlockHeight } from './height'

const schema = getSchema([StarterKit, HtmlBlock])
const type = schema.nodes.htmlBlock

// Enough of an element for the parse rules, which only read attributes.
const element = (attrs: Record<string, string>) =>
  ({ getAttribute: (name: string) => attrs[name] ?? null }) as unknown as HTMLElement

// The attributes of the node made from the block's markup. Tiptap leaves out the ones
// that parse to null, so those take their default.
const parse = (attrs: Record<string, string>) => {
  const rule = type.spec.parseDOM![0]
  return type.create(rule.getAttrs!(element(attrs)) || null).attrs
}

describe('htmlBlockHeight', () => {
  it('keeps a usable height, rounded', () => {
    expect(htmlBlockHeight(250)).toBe(250)
    expect(htmlBlockHeight(250.6)).toBe(251)
    expect(htmlBlockHeight('320')).toBe(320)
  })

  it('never goes below the minimum', () => {
    expect(htmlBlockHeight(10)).toBe(HTML_BLOCK_MIN_HEIGHT)
    expect(htmlBlockHeight(-50)).toBe(HTML_BLOCK_MIN_HEIGHT)
  })

  it('falls back to the default for anything else', () => {
    for (const value of [undefined, null, '', 'tall', NaN, Infinity, {}]) {
      expect(htmlBlockHeight(value)).toBe(HTML_BLOCK_DEFAULT_HEIGHT)
    }
  })
})

describe('htmlBlock node', () => {
  it('is an atom block that starts without a file, at the default height', () => {
    const node = type.create()
    expect(node.isAtom).toBe(true)
    expect(node.isBlock).toBe(true)
    expect(node.attrs).toEqual({ src: null, height: HTML_BLOCK_DEFAULT_HEIGHT })
  })

  it('loads from the note JSON', () => {
    const node = schema.nodeFromJSON({ type: 'htmlBlock', attrs: { src: 'a.html', height: 250 } })
    expect(node.attrs).toEqual({ src: 'a.html', height: 250 })
  })

  it('renders its own markup', () => {
    const spec = type.spec.toDOM!(type.create({ src: 'a.html', height: 250 }))
    expect(spec).toEqual(['div', { 'data-src': 'a.html', 'data-height': '250', 'data-type': 'html-block' }])
  })

  it('renders no src while it has no file', () => {
    const spec = type.spec.toDOM!(type.create())
    expect(spec).toEqual(['div', { 'data-height': String(HTML_BLOCK_DEFAULT_HEIGHT), 'data-type': 'html-block' }])
  })

  it('parses back its own markup', () => {
    expect(parse({ 'data-src': 'a.html', 'data-height': '250' })).toEqual({ src: 'a.html', height: 250 })
    expect(parse({})).toEqual({ src: null, height: HTML_BLOCK_DEFAULT_HEIGHT })
  })

  // Pasted HTML from elsewhere must never become an HTML block.
  it('only matches its own markup', () => {
    expect(type.spec.parseDOM).toEqual([expect.objectContaining({ tag: 'div[data-type="html-block"]' })])
  })
})
