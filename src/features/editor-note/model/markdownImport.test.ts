import { describe, expect, it } from 'vitest'
import { Node, getSchema, type AnyExtension, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { TextStyle, Color, BackgroundColor } from '@tiptap/extension-text-style'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Table } from '@/features/editor-note/tiptap/extensions/table/Table'
import { Spoiler } from '@/features/editor-note/tiptap/extensions/spoiler/Spoiler'
import Image from '@tiptap/extension-image'
import { InlineMath, BlockMath } from '@tiptap/extension-mathematics'
import BaseEmoji from '@tiptap/extension-emoji'
import TextAlign from '@tiptap/extension-text-align'

import {
  HIGHLIGHT_COLOR,
  createMarkdownImporter,
  localAssetRefs,
  plainTextNote,
  withAssets,
  type MarkdownImportOptions,
} from './markdownImport'

// The editor's extensions, minus the Vue node views. The app's own block nodes are
// stand-ins with the same name, content and attributes.
const extensions: AnyExtension[] = [
  StarterKit,
  Subscript,
  Superscript,
  Spoiler,
  TextStyle,
  Color,
  BackgroundColor,
  TaskList,
  TaskItem.configure({ nested: true }),
  Table,
  Image.configure({ inline: false }).extend({
    addAttributes() {
      return { ...this.parent?.(), width: { default: null } }
    },
  }),
  InlineMath,
  BlockMath,
  BaseEmoji,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Node.create({ name: 'pageReference', group: 'inline', inline: true, atom: true, addAttributes: () => ({ pageId: { default: null } }) }),
  Node.create({ name: 'pdfBlock', group: 'block', atom: true, addAttributes: () => ({ src: { default: null }, name: { default: '' } }) }),
  Node.create({ name: 'mermaidBlock', group: 'block', atom: true, addAttributes: () => ({ code: { default: '' } }) }),
  Node.create({ name: 'callout', group: 'block', content: 'block+', addAttributes: () => ({ emoji: { default: '💡' } }) }),
]

const schema = getSchema(extensions)
const importer = createMarkdownImporter(extensions)

const options: MarkdownImportOptions = {
  fileName: 'From file',
  resolvePage: (target) => (target.toLowerCase() === 'other page' ? 'page-1' : null),
}

// The note, checked to be one the editor can open.
function parse(markdown: string, overrides: Partial<MarkdownImportOptions> = {}) {
  const note = importer(markdown, { ...options, ...overrides })
  expect(() => schema.nodeFromJSON(note.doc).check()).not.toThrow()
  return note
}

const body = (markdown: string) => parse(markdown).doc.content ?? []

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })

// Leaves out the keys that are undefined, which the parser leaves on some nodes.
const clean = (value: unknown) => JSON.parse(JSON.stringify(value))

describe('markdown import: title', () => {
  it('takes a leading level-1 heading as the title and leaves it out of the note', () => {
    const note = parse('# My **note**\n\nText')
    expect(note.title).toBe('My note')
    expect(clean(note.doc.content)).toEqual([p(text('Text'))])
  })

  it("uses the file's name without a leading level-1 heading", () => {
    expect(parse('## Part\n\nText').title).toBe('From file')
    expect(parse('Text\n\n# Later').title).toBe('From file')
  })

  it('leaves out front matter before the heading', () => {
    const note = parse('---\ntags: [a, b]\naliases: x\n---\n# Title\n\nText')
    expect(note.title).toBe('Title')
    expect(clean(note.doc.content)).toEqual([p(text('Text'))])
  })

  it('gives an empty file one empty paragraph', () => {
    expect(clean(parse('').doc)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })
})

describe('markdown import: text', () => {
  it('reads standard formatting', () => {
    expect(clean(body('**bold** *italic* ~~gone~~ `code` [link](https://x.y)'))).toEqual([
      p(
        text('bold', [{ type: 'bold' }]),
        text(' '),
        text('italic', [{ type: 'italic' }]),
        text(' '),
        text('gone', [{ type: 'strike' }]),
        text(' '),
        text('code', [{ type: 'code' }]),
        text(' '),
        text('link', [{ type: 'link', attrs: { href: 'https://x.y', title: null } }]),
      ),
    ])
  })

  it('keeps single line breaks inside a paragraph', () => {
    expect(clean(body('one\ntwo'))).toEqual([p(text('one'), { type: 'hardBreak' }, text('two'))])
  })

  it('gives ==highlighted== text the yellow background', () => {
    expect(clean(body('a ==marked== b'))).toEqual([
      p(text('a '), text('marked', [{ type: 'textStyle', attrs: { backgroundColor: HIGHLIGHT_COLOR } }]), text(' b')),
    ])
  })

  it('reads ||spoilers||, as the export writes them', () => {
    expect(clean(body('a ||secret|| b'))).toEqual([p(text('a '), text('secret', [{ type: 'spoiler' }]), text(' b'))])
  })

  it('leaves out %% comments %%, but not in code', () => {
    expect(clean(body('a %%hidden%% b\n\n%%\nblock\n%%\n\n```\n%%kept%%\n```'))).toEqual([
      p(text('a  b')),
      { type: 'codeBlock', attrs: { language: null }, content: [text('%%kept%%')] },
    ])
  })

  it('ends a comment at its first closing %%', () => {
    expect(clean(body('%%a%% kept\nalso kept %%b%%'))).toEqual([p(text(' kept'), { type: 'hardBreak' }, text('also kept '))])
  })

  it('reads inline and block math', () => {
    expect(clean(body('$x^2$\n\n$$\na+b\n$$'))).toEqual([
      p({ type: 'inlineMath', attrs: { latex: 'x^2' } }),
      { type: 'blockMath', attrs: { latex: 'a+b' } },
    ])
  })
})

describe('markdown import: blocks', () => {
  it('reads lists, checklists and tables', () => {
    const content = body('- [ ] todo\n- [x] done\n\n1. one\n\n| a | b |\n|---|---|\n| 1 | 2 |')
    expect(content.map((node) => node.type)).toEqual(['taskList', 'orderedList', 'table'])
    expect(content[0].content?.map((item) => item.attrs?.checked)).toEqual([false, true])
  })

  it('turns a mermaid fence into a diagram', () => {
    expect(clean(body('```mermaid\ngraph TD\n  A --> B\n```'))).toEqual([{ type: 'mermaidBlock', attrs: { code: 'graph TD\n  A --> B' } }])
  })

  it('turns an Obsidian callout into a callout with its title in bold', () => {
    expect(clean(body('> [!warning]- Be careful\n> The body\n>\n> More'))).toEqual([
      {
        type: 'callout',
        attrs: { emoji: '⚠️' },
        content: [p(text('Be careful', [{ type: 'bold' }])), p(text('The body')), p(text('More'))],
      },
    ])
  })

  it('gives a callout of a type Obsidian doesn\'t know the note emoji, and one without a title no title', () => {
    expect(clean(body('> [!custom]\n> Body'))).toEqual([{ type: 'callout', attrs: { emoji: '📝' }, content: [p(text('Body'))] }])
  })

  it('reads a quote starting with an emoji as a callout, as the export writes them', () => {
    expect(clean(body('> 💡 An idea'))).toEqual([{ type: 'callout', attrs: { emoji: '💡' }, content: [p(text('An idea'))] }])
    expect(clean(body('> 🇩🇪 Flag'))).toEqual([{ type: 'callout', attrs: { emoji: '🇩🇪' }, content: [p(text('Flag'))] }])
  })

  it('keeps other quotes', () => {
    expect(clean(body('> Just a quote'))).toEqual([{ type: 'blockquote', content: [p(text('Just a quote'))] }])
  })
})

describe('markdown import: links and files', () => {
  it('turns a wiki link to a page that is there into a page reference', () => {
    expect(clean(body('See [[Other page]] and [[other page#Part|this]].'))).toEqual([
      p(
        text('See '),
        { type: 'pageReference', attrs: { pageId: 'page-1' } },
        text(' and '),
        { type: 'pageReference', attrs: { pageId: 'page-1' } },
        text('.'),
      ),
    ])
  })

  it('keeps the text of a wiki link to a page that is not there', () => {
    expect(clean(body('[[Missing]] and [[Missing|shown]]'))).toEqual([p(text('Missing and shown'))])
  })

  it('moves images out of their paragraph onto their own line', () => {
    expect(clean(body('before ![alt](pics/a.png) after'))).toEqual([
      p(text('before')),
      { type: 'image', attrs: { src: 'pics/a.png', alt: 'alt', title: null } },
      p(text('after')),
    ])
  })

  it('reads embedded images and PDFs, and a width after the bar', () => {
    expect(clean(body('![[a.png|300]]\n\n![[doc.pdf]]\n\n![small|120](b.png)'))).toEqual([
      { type: 'image', attrs: { src: 'a.png', width: 300 } },
      { type: 'pdfBlock', attrs: { src: 'doc.pdf', name: 'doc' } },
      { type: 'image', attrs: { src: 'b.png', alt: 'small', title: null, width: 120 } },
    ])
  })

  it('lists the local files and puts in their stored names', () => {
    const { doc } = parse('![[a.png]]\n\n![web](https://x.y/b.png)\n\n![gone](c.png)\n\n![[doc.pdf]]')
    expect([...localAssetRefs(doc)]).toEqual(['a.png', 'c.png', 'doc.pdf'])

    const done = withAssets(doc, new Map([['a.png', 'uuid-a.webp'], ['c.png', null], ['doc.pdf', 'uuid-d.pdf']]))
    expect(() => schema.nodeFromJSON(done).check()).not.toThrow()
    expect(clean(done.content)).toEqual([
      { type: 'image', attrs: { src: 'uuid-a.webp' } },
      { type: 'image', attrs: { src: 'https://x.y/b.png', alt: 'web', title: null } },
      p(text('gone (c.png)')),
      { type: 'pdfBlock', attrs: { src: 'uuid-d.pdf', name: 'doc' } },
    ])
  })
})

describe('markdown import: plain text fallback', () => {
  it('keeps every paragraph of the file as text', () => {
    const doc = plainTextNote('---\na: 1\n---\nfirst\nline\n\n\nsecond')
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow()
    expect(doc.content).toEqual([p(text('first'), { type: 'hardBreak' }, text('line')), p(text('second'))])
  })
})
