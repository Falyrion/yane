import { describe, expect, it } from 'vitest'
import { Node, getSchema, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'

import { wrapBlockPageReferences } from './wrapBlockPageReferences'

const ref = (pageId: string): JSONContent => ({ type: 'pageReference', attrs: { pageId } })
const text = (value: string): JSONContent => ({ type: 'text', text: value })
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

// The editor's schema as far as it matters here, with the reference inline.
const schema = getSchema([
  StarterKit,
  TableKit,
  Node.create({ name: 'pageReference', group: 'inline', inline: true, atom: true, addAttributes: () => ({ pageId: { default: null } }) }),
  Node.create({ name: 'callout', group: 'block', content: 'block+' }),
])

describe('wrapBlockPageReferences', () => {
  it('moves a reference sitting directly in the doc into a paragraph of its own', () => {
    expect(wrapBlockPageReferences(doc(p(text('a')), ref('p1'), p(text('b'))))).toEqual(
      doc(p(text('a')), p(ref('p1')), p(text('b'))),
    )
  })

  it('gives each of several references in a row its own paragraph', () => {
    expect(wrapBlockPageReferences(doc(ref('p1'), ref('p2')))).toEqual(doc(p(ref('p1')), p(ref('p2'))))
  })

  it('moves references in nested block containers', () => {
    const stored = doc(
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('item')), ref('p1')] }] },
      { type: 'callout', content: [ref('p2')] },
      { type: 'blockquote', content: [ref('p3')] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [ref('p4')] }] }] },
    )
    const wrapped = wrapBlockPageReferences(stored)
    expect(() => schema.nodeFromJSON(wrapped).check()).not.toThrow()
    expect(() => schema.nodeFromJSON(stored).check()).toThrow()
  })

  it('leaves references already inside text alone and returns the same object', () => {
    const inline = doc(p(text('See '), ref('p1')), { type: 'heading', attrs: { level: 1 }, content: [ref('p2')] })
    expect(wrapBlockPageReferences(inline)).toBe(inline)
  })

  it('changes nothing when run again', () => {
    const once = wrapBlockPageReferences(doc(ref('p1')))
    expect(wrapBlockPageReferences(once)).toBe(once)
  })
})
