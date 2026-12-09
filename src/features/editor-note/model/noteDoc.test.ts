import { describe, expect, it, vi } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, Color, BackgroundColor } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import { TableKit } from '@tiptap/extension-table'

vi.mock('@/features/pages', () => ({
  NOTE_INITIAL_CONTENT: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
}))

import { isNoteDoc, parseDoc, serializeDoc } from './noteDoc'

describe('isNoteDoc', () => {
  it('accepts a TipTap document', () => {
    expect(isNoteDoc({ type: 'doc', content: [] })).toBe(true)
  })

  it.each([
    ['null', null],
    ['a string', 'doc'],
    ['an array', []],
    ['an empty object', {}],
    ['another node type', { type: 'paragraph' }],
  ])('rejects %s', (_name, value) => {
    expect(isNoteDoc(value)).toBe(false)
  })
})

describe('parseDoc', () => {
  it('parses a stored document', () => {
    expect(parseDoc('{"type":"doc","content":[]}')).toEqual({ type: 'doc', content: [] })
  })

  it('falls back to the empty document for display', () => {
    const empty = { type: 'doc', content: [{ type: 'paragraph' }] }
    expect(parseDoc(null)).toEqual(empty)
    expect(parseDoc('{ nope')).toEqual(empty)
  })

  it('moves a page reference saved as a block into a paragraph', () => {
    const ref = { type: 'pageReference', attrs: { pageId: 'p1' } }
    const stored = { type: 'doc', content: [{ type: 'paragraph' }, ref] }
    expect(parseDoc(JSON.stringify(stored))).toEqual({
      type: 'doc',
      content: [{ type: 'paragraph' }, { type: 'paragraph', content: [ref] }],
    })
  })
})

describe('serializeDoc', () => {
  const schema = getSchema([
    StarterKit,
    TextStyle,
    Color,
    BackgroundColor,
    TableKit,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
  ])

  // What the editor holds for a document, with every attribute filled in.
  const live = (content: JSONContent[]) => schema.nodeFromJSON({ type: 'doc', content }).toJSON() as JSONContent
  const saved = (content: JSONContent[]) => JSON.parse(serializeDoc(live(content), schema)) as JSONContent

  it('leaves out an attribute that is null and defaults to null', () => {
    expect(live([{ type: 'paragraph' }]).content?.[0]?.attrs).toEqual({ textAlign: null })
    expect(saved([{ type: 'paragraph' }])).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })

  it('leaves out an attribute at a default other than null', () => {
    const heading = { type: 'heading', content: [{ type: 'text', text: 'Title' }] }
    expect(live([heading]).content?.[0]?.attrs).toMatchObject({ level: 1 })
    expect(saved([heading]).content?.[0]).toEqual(heading)
  })

  it('keeps a value that differs from a default other than null', () => {
    const heading = { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] }
    expect(saved([heading]).content?.[0]).toEqual(heading)
  })

  it('leaves out the default parts of a table cell', () => {
    const cell = (attrs?: Record<string, unknown>) => ({
      type: 'tableCell',
      ...(attrs ? { attrs } : {}),
      content: [{ type: 'paragraph' }],
    })
    const table = {
      type: 'table',
      content: [{ type: 'tableRow', content: [cell(), cell({ colspan: 2 })] }],
    }
    expect(saved([table]).content?.[0]).toEqual(table)
  })

  it('leaves out the default parts of a link', () => {
    const text = {
      type: 'text',
      text: 'A link',
      marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
    }
    expect(saved([{ type: 'paragraph', content: [text] }]).content?.[0]?.content?.[0]).toEqual(text)
  })

  it('reaches nested nodes', () => {
    const list = { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }
    expect(saved([list]).content?.[0]).toEqual(list)
  })

  it('keeps a value that is set', () => {
    const paragraph = { type: 'paragraph', attrs: { textAlign: 'center' } }
    expect(saved([paragraph]).content?.[0]).toEqual(paragraph)
  })

  it('leaves out null attributes on marks and keeps the rest', () => {
    const text = { type: 'text', text: 'Red', marks: [{ type: 'textStyle', attrs: { color: '#f00' } }] }
    expect(saved([{ type: 'paragraph', content: [text] }]).content?.[0]?.content?.[0]).toEqual(text)
  })

  it('keeps a null where the default is something else', () => {
    const link = { type: 'link', attrs: { href: 'https://example.com', target: null } }
    const text = { type: 'text', text: 'A link', marks: [link] }
    const mark = saved([{ type: 'paragraph', content: [text] }]).content?.[0]?.content?.[0]?.marks?.[0]
    expect(mark?.attrs).toMatchObject({ href: 'https://example.com', target: null })
    expect(mark?.attrs).not.toHaveProperty('title')
  })

  it('loads back into the same document', () => {
    const content = [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Title' }] },
      { type: 'paragraph', attrs: { textAlign: 'right' } },
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph' }] }] },
        ],
      },
    ]
    const doc = live(content)
    const reloaded = schema.nodeFromJSON(JSON.parse(serializeDoc(doc, schema))).toJSON()
    expect(reloaded).toEqual(doc)
  })

  it('leaves the live document alone', () => {
    const doc = live([{ type: 'paragraph' }])
    const attrs = doc.content?.[0]?.attrs
    serializeDoc(doc, schema)
    expect(attrs).toEqual({ textAlign: null })
    expect(doc.content?.[0]?.attrs).toBe(attrs)
  })
})
