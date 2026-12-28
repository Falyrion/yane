import { describe, expect, it, vi } from 'vitest'
import { Node, type AnyExtension, type JSONContent } from '@tiptap/core'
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

vi.mock('@/features/media', () => ({
  isStoredImageRef: (src: string) => src.length > 0 && !/^(https?:|data:|blob:)/i.test(src),
  isStoredPdfRef: (src: string) => src.length > 0 && !/^(https?:|data:|blob:)/i.test(src),
}))

import { markdownFileName, noteToMarkdown, noteToMarkdownExport, type MarkdownExportOptions } from './markdownExport'

// The editor's extensions, minus the Vue node views. The app's own block nodes are
// stand-ins of the same name: the export rewrites them before serializing.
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
  Image.configure({ inline: false }),
  InlineMath,
  BlockMath,
  BaseEmoji,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Node.create({ name: 'tocBlock', group: 'block', atom: true }),
  Node.create({ name: 'pageReference', group: 'inline', inline: true, atom: true }),
  Node.create({ name: 'whiteboardBlock', group: 'block', atom: true }),
  Node.create({ name: 'timelineBlock', group: 'block', atom: true }),
  Node.create({ name: 'pdfBlock', group: 'block', atom: true }),
  Node.create({ name: 'htmlBlock', group: 'block', atom: true }),
  Node.create({ name: 'mermaidBlock', group: 'block', atom: true, addAttributes: () => ({ code: { default: '' } }) }),
  Node.create({ name: 'callout', group: 'block', content: 'block+' }),
  Node.create({ name: 'columnList', group: 'block', content: 'column+' }),
  Node.create({ name: 'column', content: 'block+' }),
]

const options: MarkdownExportOptions = {
  title: 'My note',
  pageTitle: (pageId) => (pageId === 'live' ? 'Other page' : null),
  emoji: (name) => (name === 'smile' ? '😄' : undefined),
}

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content })
const h = (level: number, value: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(value)] })
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

const toMarkdown = (...content: JSONContent[]) => noteToMarkdown(doc(...content), extensions, options)

describe('noteToMarkdown', () => {
  it('puts the title on top as the only level-1 heading line', () => {
    expect(toMarkdown(p(text('Hello')))).toBe('# My note\n\nHello\n')
  })

  it('escapes Markdown syntax in the title', () => {
    const md = noteToMarkdown(doc(), extensions, { ...options, title: 'a *b* [c]' })
    expect(md).toBe('# a \\*b\\* \\[c\\]\n')
  })

  it('keeps Markdown formatting and drops the rest, keeping the text', () => {
    const md = toMarkdown(
      p(
        text('bold', [{ type: 'bold' }]),
        text(' '),
        text('under', [{ type: 'underline' }]),
        text(' '),
        text('red', [{ type: 'textStyle', attrs: { color: '#f00' } }]),
        text(' H'),
        text('2', [{ type: 'subscript' }]),
        text('O '),
        text('link', [{ type: 'link', attrs: { href: 'https://example.com' } }]),
      ),
    )
    expect(md).toContain('**bold** under red H2O [link](https://example.com)')
  })

  it("writes a spoiler between ||, Discord's syntax, with the formatting inside it", () => {
    const md = toMarkdown(
      p(
        text('The end: '),
        text('he was ', [{ type: 'spoiler' }]),
        text('a ghost', [{ type: 'spoiler' }, { type: 'bold' }]),
        text(' all along.'),
      ),
    )
    expect(md).toBe('# My note\n\nThe end: ||he was **a ghost**|| all along.\n')
  })

  it("escapes a | in a table cell, a spoiler's too, so it doesn't split the cell", () => {
    const cell = (type: string, ...content: JSONContent[]): JSONContent => ({ type, content: [p(...content)] })
    const md = toMarkdown({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', text('A')), cell('tableHeader', text('B'))] },
        {
          type: 'tableRow',
          content: [
            cell('tableCell', text('secret', [{ type: 'spoiler' }])),
            cell('tableCell', text('a|b '), text('x|y', [{ type: 'code' }]), text(' c\\')),
          ],
        },
      ],
    })
    expect(md).toContain('| \\|\\|secret\\|\\| | a\\|b `x\\|y` c\\\\ |')
  })

  it('drops alignment', () => {
    const md = toMarkdown({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [text('Centered')] })
    expect(md).toBe('# My note\n\nCentered\n')
  })

  it('points stored images into the images folder and leaves web images alone', () => {
    const md = toMarkdown(
      { type: 'image', attrs: { src: 'abc.webp', alt: 'Cat', width: 300, align: 'center' } },
      { type: 'image', attrs: { src: 'https://example.com/dog.png' } },
    )
    expect(md).toContain('![Cat](./images/abc.webp)')
    expect(md).toContain('![](https://example.com/dog.png)')
  })

  it('names the media files it links to, each once, in order', () => {
    const img = '00000000-0000-4000-8000-00000000000a.webp'
    const pdf = '00000000-0000-4000-8000-00000000000b.pdf'
    const gif = '00000000-0000-4000-8000-00000000000c.gif'
    const exported = noteToMarkdownExport(doc(
      { type: 'image', attrs: { src: img } },
      { type: 'pdfBlock', attrs: { src: pdf, name: 'Spec' } },
      { type: 'callout', content: [{ type: 'image', attrs: { src: gif } }, { type: 'image', attrs: { src: img } }] },
      { type: 'image', attrs: { src: 'https://example.com/dog.png' } },
      { type: 'image', attrs: { src: 'not-a-media-name.png' } },
      { type: 'whiteboardBlock', attrs: { src: 'board' } },
      { type: 'htmlBlock', attrs: { src: '00000000-0000-4000-8000-00000000000d.html' } },
    ), extensions, options)
    expect(exported.files).toEqual([{ kind: 'image', name: img }, { kind: 'pdf', name: pdf }, { kind: 'image', name: gif }])
    expect(exported.text).toContain(`![](./images/${img})`)
    expect(exported.text, 'a link is written all the same').toContain('![](./images/not-a-media-name.png)')
    expect(noteToMarkdown(doc({ type: 'image', attrs: { src: img } }), extensions, options)).toBe(`# My note\n\n![](./images/${img})\n`)
  })

  it('writes the table of contents as a nested list of the headings', () => {
    const md = toMarkdown({ type: 'tocBlock' }, h(1, 'Intro'), h(2, 'Details'), h(3, 'More'), h(2, 'Other'), h(1, 'End'))
    expect(md).toContain('- Intro\n  - Details\n    - More\n  - Other\n- End')
  })

  it('leaves out a table of contents with no headings', () => {
    expect(toMarkdown({ type: 'tocBlock' }, p(text('Only text')))).toBe('# My note\n\nOnly text\n')
  })

  it('writes a page reference as its title inside the text and drops a dead one', () => {
    const md = toMarkdown(
      p(text('See '), { type: 'pageReference', attrs: { pageId: 'live' } }, text(' for more.')),
      p(text('Gone:'), { type: 'pageReference', attrs: { pageId: 'gone' } }),
    )
    expect(md).toBe('# My note\n\nSee Other page for more.\n\nGone:\n')
  })

  it('keeps Markdown formatting on a page reference', () => {
    const md = toMarkdown(p({ type: 'pageReference', attrs: { pageId: 'live' }, marks: [{ type: 'bold' }] }))
    expect(md).toBe('# My note\n\n**Other page**\n')
  })

  it('leaves out a line that only held a dead page reference', () => {
    const md = toMarkdown(p({ type: 'pageReference', attrs: { pageId: 'gone' } }), p(text('Next')))
    expect(md).toBe('# My note\n\nNext\n')
  })

  it('writes a PDF block as a link with its name to the pdf folder', () => {
    const md = toMarkdown(
      { type: 'pdfBlock', attrs: { src: 'abc.pdf', name: 'Annual report' } },
      { type: 'pdfBlock', attrs: { src: 'def.pdf', name: '' } },
    )
    expect(md).toBe('# My note\n\n[Annual report](./pdf/abc.pdf)\n\n[Untitled PDF](./pdf/def.pdf)\n')
  })

  it('writes an HTML embed as a placeholder line', () => {
    const md = toMarkdown(
      p(text('Before')),
      { type: 'htmlBlock', attrs: { src: 'abc.html', height: 300 } },
      p(text('After')),
    )
    expect(md).toBe('# My note\n\nBefore\n\nEmbedded HTML (cannot be exported)\n\nAfter\n')
  })

  it('writes the placeholder for an HTML embed without a file and inside a callout too', () => {
    const md = toMarkdown(
      { type: 'htmlBlock', attrs: { src: null, height: 400 } },
      { type: 'callout', attrs: { emoji: 'smile' }, content: [{ type: 'htmlBlock', attrs: { src: 'a.html', height: 400 } }] },
    )
    expect(md.match(/Embedded HTML \(cannot be exported\)/g)).toHaveLength(2)
  })

  it('leaves out whiteboards', () => {
    expect(toMarkdown(p(text('Before')), { type: 'whiteboardBlock', attrs: { boardId: 'b' } }, p(text('After'))))
      .toBe('# My note\n\nBefore\n\nAfter\n')
  })

  it('writes a timeline as its title and a list of its items in date order, with linked pages', () => {
    const md = toMarkdown({
      type: 'timelineBlock',
      attrs: {
        title: 'History',
        scale: '100y',
        items: [
          { id: 'b', title: 'Rome founded', start: '-0752', end: '-0752', lane: 0, color: 'blue' },
          { id: 'a', title: 'Bronze Age', start: '-3299', end: '-1199', lane: 1, color: 'orange' },
          { id: 'c', title: '', start: '2026-10-26', end: '2026-11-24', lane: 2, color: 'pink', pageId: 'live' },
          { id: 'e', title: 'Gone', start: '2026-12-01', end: '2026-12-01', lane: 4, color: 'teal', pageId: 'gone' },
          { id: 'd', title: 'Dinosaurs die out', start: '-65998000', end: '-65998000', lane: 3, color: 'green' },
        ],
      },
    })
    expect(md).toBe(
      '# My note\n\n**History**\n\n' +
        '- Dinosaurs die out: 66 million years ago\n' +
        '- Bronze Age: 3300 BCE – 1200 BCE\n' +
        '- Rome founded: 753 BCE\n' +
        '- Untitled: Oct 26 – Nov 24, 2026 (Other page)\n' +
        '- Gone: Dec 1, 2026\n',
    )
  })

  it('leaves out an empty timeline without a title', () => {
    expect(toMarkdown(p(text('Before')), { type: 'timelineBlock', attrs: { title: '', items: [] } })).toBe('# My note\n\nBefore\n')
  })

  it('writes emoji as their character, or their shortcode when unknown', () => {
    const md = toMarkdown(p(text('Hi '), { type: 'emoji', attrs: { name: 'smile' } }, text(' '), { type: 'emoji', attrs: { name: 'nope' } }))
    expect(md).toContain('Hi 😄 :nope:')
  })

  it('writes checklists as plain bullet lists, nested ones too', () => {
    const item = (checked: boolean, value: string, ...rest: JSONContent[]): JSONContent =>
      ({ type: 'taskItem', attrs: { checked }, content: [p(text(value)), ...rest] })
    const md = toMarkdown({
      type: 'taskList',
      content: [item(true, 'Done', { type: 'taskList', content: [item(false, 'Sub')] }), item(false, 'Open')],
    })
    expect(md).toBe('# My note\n\n- Done\n  - Sub\n- Open\n')
  })

  it('writes math, code and tables', () => {
    const cell = (type: string, value: string): JSONContent => ({ type, content: [p(text(value))] })
    const md = toMarkdown(
      p(text('Inline '), { type: 'inlineMath', attrs: { latex: 'a^2' } }),
      { type: 'blockMath', attrs: { latex: 'E=mc^2' } },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const a = 1')] },
      {
        type: 'table',
        content: [
          { type: 'tableRow', content: [cell('tableHeader', 'A'), cell('tableHeader', 'B')] },
          { type: 'tableRow', content: [cell('tableCell', '1'), cell('tableCell', '2')] },
        ],
      },
    )
    expect(md).toContain('Inline $a^2$')
    expect(md).toContain('$$\nE=mc^2\n$$')
    expect(md).toContain('```ts\nconst a = 1\n```')
    expect(md).toMatch(/\n\n\| A +\| B +\|/)
  })

  it('writes a diagram as a mermaid fence, and leaves out an empty one', () => {
    const md = toMarkdown(
      { type: 'mermaidBlock', attrs: { code: 'flowchart LR\n    a --> b' } },
      { type: 'mermaidBlock', attrs: { code: '  ' } },
      p(text('After')),
    )
    expect(md).toBe('# My note\n\n```mermaid\nflowchart LR\n    a --> b\n```\n\nAfter\n')
  })

  it('writes columns one after the other, without their empty lines', () => {
    const column = (...content: JSONContent[]): JSONContent => ({ type: 'column', content })
    const md = toMarkdown(
      { type: 'tocBlock' },
      { type: 'columnList', content: [column(h(2, 'Left'), p(text('One'))), column(p()), column(p(text('Two')))] },
      p(text('After')),
    )
    expect(md).toBe('# My note\n\n- Left\n\n## Left\n\nOne\n\nTwo\n\nAfter\n')
  })

  it("writes a table column's alignment, and leaves out cell colors and vertical alignment", () => {
    const cell = (type: string, value: string, attrs: Record<string, unknown> = {}): JSONContent => ({ type, attrs, content: [p(text(value))] })
    const md = toMarkdown({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'Left'), cell('tableHeader', 'Mid', { align: 'center' }), cell('tableHeader', 'Right', { align: 'right' })] },
        {
          type: 'tableRow',
          content: [
            cell('tableCell', 'a', { backgroundColor: '#ff0000', verticalAlign: 'middle' }),
            cell('tableCell', 'b', { align: 'center' }),
            cell('tableCell', 'c', { align: 'right' }),
          ],
        },
      ],
    })
    expect(md).toMatch(/\| -+ \| :-+: \| -+: \|/)
    expect(md).toMatch(/\| a +\| b +\| c +\|/)
    expect(md).not.toMatch(/ff0000|middle|<|style/)
  })

  it('sets blocks apart by exactly one blank line', () => {
    const table: JSONContent = {
      type: 'table',
      content: [{ type: 'tableRow', content: [{ type: 'tableHeader', content: [p(text('A'))] }] }],
    }
    const md = toMarkdown(h(3, 'Sub'), table, p(text('After')))
    expect(md).not.toMatch(/\n{3,}/)
    expect(md).toMatch(/^# My note\n\n### Sub\n\n\| A +\|\n\| -+ \|\n\nAfter\n$/)
  })

  it('leaves out empty lines between blocks', () => {
    const md = toMarkdown(h(2, 'Heading'), p(), p(), p(text('Text')), { type: 'blockquote', content: [p(), p(text('Quote'))] }, p())
    expect(md).toBe('# My note\n\n## Heading\n\nText\n\n> Quote\n')
  })

  it('writes a callout as a quote starting with its emoji, leaving out empty lines', () => {
    const callout = (emoji: string, ...content: JSONContent[]): JSONContent => ({ type: 'callout', attrs: { emoji }, content })
    const md = toMarkdown(
      callout('💡', p(), p(text('Tip')), p(), p(text('More'))),
      callout('⚠️', { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('a'))] }] }),
    )
    expect(md).toBe('# My note\n\n> 💡 Tip\n>\n> More\n\n> ⚠️\n>\n> - a\n')
  })

  it('writes lists, quotes, rules and line breaks', () => {
    const md = toMarkdown(
      p(text('one'), { type: 'hardBreak' }, text('two')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('a')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('b'))] }] }] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [p(text('first'))] }] },
      { type: 'blockquote', content: [p(text('quote'))] },
      { type: 'horizontalRule' },
    )
    expect(md).toBe('# My note\n\none  \ntwo\n\n- a\n  - b\n\n1. first\n\n> quote\n\n---\n')
  })

  it('numbers lettered lists', () => {
    const md = toMarkdown({
      type: 'orderedList',
      attrs: { start: 1, type: 'a' },
      content: [
        { type: 'listItem', content: [p(text('first'))] },
        { type: 'listItem', content: [p(text('second'))] },
      ],
    })
    expect(md).toBe('# My note\n\n1. first\n2. second\n')
  })
})

describe('markdownFileName', () => {
  it.each([
    ['Meeting notes', 'Meeting notes.md'],
    ['a/b\\c:d*e?f"g<h>i|j', 'a b c d e f g h i j.md'],
    ['  spaced   out  ', 'spaced out.md'],
    ['trailing dots...', 'trailing dots.md'],
    ['', 'Untitled.md'],
    ['???', 'Untitled.md'],
    ['CON', '_CON.md'],
    ['nul.txt', '_nul.txt.md'],
    ['banner', 'banner.md'],
    ['🦎 Lizards', '🦎 Lizards.md'],
  ])('%j → %j', (title, expected) => {
    expect(markdownFileName(title)).toBe(expected)
  })

  it('shortens very long titles without splitting characters', () => {
    const name = markdownFileName('🦎'.repeat(200))
    expect(name).toBe(`${'🦎'.repeat(120)}.md`)
  })
})
