import type { AnyExtension, JSONContent } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import { isStoredImageRef, isStoredPdfRef } from '@/features/media'
import {
  placeItem,
  readItems,
  type TimelineItem,
} from '@/features/editor-note/tiptap/extensions/timeline-block/timeline/items'
import { rangeLabel } from '@/features/editor-note/tiptap/extensions/timeline-block/timeline/dates'
import { i18n } from '@/shared/i18n'

// Turns a note into the Markdown file "Export as Markdown" writes into the page's
// folder (notes/<pageUuid>/<title>.md). The editor's extensions do the actual
// serializing (@tiptap/markdown reads each one's `renderMarkdown`); this module first
// rewrites the document into what Markdown can say:
//   - images point into the page's images/ folder, which sits next to the file
//   - formatting Markdown has no syntax for (colour, underline, sub/superscript, etc.) is
//     dropped, keeping the text; alignment is an attribute nothing renders anyway
//   - a table of contents becomes a plain nested list of the headings
//   - a timeline becomes its title, then a list of its items with their dates
//   - a page reference becomes its page's title as plain text
//   - a PDF block becomes a link with its name to the file in the page's pdf/ folder
//   - an HTML embed becomes a line saying it can't be exported
//   - emoji become their character instead of a `:shortcode:`
//   - checklists become plain bullet lists
//   - lettered and roman lists become numbered ones
//   - a callout becomes a quote that starts with its emoji
//   - whiteboard blocks are left out
// Nodes with no Markdown handler at all are dropped by the serializer, children and all.

export interface MarkdownExportOptions {
  // The page's title, written as the file's top-level heading.
  title: string
  // The live title of a referenced page, or null once it's gone.
  pageTitle: (pageId: string) => string | null
  // The character of an emoji node by its name, if known.
  emoji: (name: string) => string | undefined
}

// Marks that have Markdown syntax. Any other mark is dropped and its text kept.
const MARKDOWN_MARKS = new Set(['bold', 'italic', 'strike', 'code', 'link'])

// Where a page's images sit, relative to the exported file.
const IMAGES_DIR = './images/'

// Where a page's PDFs sit, relative to the exported file.
const PDF_DIR = './pdf/'

// The characters @tiptap/markdown escapes in text, for the title it doesn't write.
function escapeText(text: string): string {
  return text.replace(/([\\`*_[\]~])/g, '\\$1')
}

// -----------------------------------------------------------------------------
// Headings, for the table of contents
// -----------------------------------------------------------------------------

interface Heading {
  level: number
  text: string
}

// The text a reader sees in a node: emoji as their character, math as its LaTeX.
function plainText(node: JSONContent, options: MarkdownExportOptions): string {
  switch (node.type) {
    case 'text':
      return node.text ?? ''
    case 'emoji':
      return emojiText(node, options)
    case 'inlineMath':
      return typeof node.attrs?.latex === 'string' ? node.attrs.latex : ''
    case 'hardBreak':
      return ' '
  }
  return (node.content ?? []).map((child) => plainText(child, options)).join('')
}

function collectHeadings(node: JSONContent, options: MarkdownExportOptions, headings: Heading[] = []): Heading[] {
  if (node.type === 'heading') {
    const text = plainText(node, options).trim()
    const level = typeof node.attrs?.level === 'number' ? node.attrs.level : 1
    if (text) headings.push({ level, text })
    return headings
  }
  for (const child of node.content ?? []) collectHeadings(child, options, headings)
  return headings
}

interface TocEntry {
  level: number
  text: string
  children: TocEntry[]
}

// The headings as a nested bullet list: each one goes under the closest heading of a
// higher level before it. Null when there are no headings.
function tocList(headings: Heading[]): JSONContent | null {
  const root: TocEntry = { level: 0, text: '', children: [] }
  const stack = [root]
  for (const { level, text } of headings) {
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop()
    const entry: TocEntry = { level, text, children: [] }
    stack[stack.length - 1].children.push(entry)
    stack.push(entry)
  }

  const toList = (entries: TocEntry[]): JSONContent => ({
    type: 'bulletList',
    content: entries.map((entry) => ({
      type: 'listItem',
      content: [
        paragraph(entry.text),
        ...(entry.children.length > 0 ? [toList(entry.children)] : []),
      ],
    })),
  })
  return root.children.length > 0 ? toList(root.children) : null
}

// -----------------------------------------------------------------------------
// Rewriting the document
// -----------------------------------------------------------------------------

function paragraph(text: string): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text }] }
}

// One timeline item's line, with its linked page's title when the page still exists:
// "Research: Nov 2 – Nov 10, 2026 (Research notes)".
function timelineLine(item: TimelineItem, dates: string, options: MarkdownExportOptions): string {
  const page = item.pageId ? options.pageTitle(item.pageId) : null
  return `${item.title.trim() || i18n.global.t('common.untitled')}: ${dates}${page ? ` (${page})` : ''}`
}

// A timeline as its title in bold, then one line per item in date order:
// "Beta testing: Nov 25 – Dec 16, 2026".
function timelineList(node: JSONContent, options: MarkdownExportOptions): JSONContent[] {
  const title = typeof node.attrs?.title === 'string' ? node.attrs.title.trim() : ''
  const items = readItems(node.attrs?.items)
    .map(placeItem)
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.startDay - b.startDay || a.endDay - b.endDay)
  const blocks: JSONContent[] = []
  if (title) blocks.push({ type: 'paragraph', content: [{ type: 'text', text: title, marks: [{ type: 'bold' }] }] })
  if (items.length > 0) {
    blocks.push({
      type: 'bulletList',
      content: items.map(({ item, start, end }) => ({
        type: 'listItem',
        content: [paragraph(timelineLine(item, rangeLabel(start, end), options))],
      })),
    })
  }
  return blocks
}

function emojiText(node: JSONContent, options: MarkdownExportOptions): string {
  const name = typeof node.attrs?.name === 'string' ? node.attrs.name : ''
  if (!name) return ''
  return options.emoji(name) ?? `:${name}:`
}

function markdownMarks(marks: JSONContent['marks']): JSONContent['marks'] {
  const kept = marks?.filter((mark) => MARKDOWN_MARKS.has(mark.type))
  return kept && kept.length > 0 ? kept : undefined
}

// Blocks whose empty paragraphs are left out (see rewriteNode).
const SPACED_CONTAINERS = new Set(['doc', 'blockquote'])

function isEmptyParagraph(node: JSONContent): boolean {
  return node.type === 'paragraph' && !node.content?.some((child) => child.type !== 'text' || child.text)
}

interface RewriteContext {
  options: MarkdownExportOptions
  toc: JSONContent | null
}

function rewriteNode(node: JSONContent, context: RewriteContext): JSONContent[] {
  switch (node.type) {
    case 'whiteboardBlock':
      return []

    case 'tocBlock':
      return context.toc ? [context.toc] : []

    case 'timelineBlock':
      return timelineList(node, context.options)

    // Inline in the text: the referenced page's title, keeping the text's Markdown
    // formatting (bold, italic, ...). A dead reference is left out.
    case 'pageReference': {
      const pageId = node.attrs?.pageId
      const title = typeof pageId === 'string' && pageId ? context.options.pageTitle(pageId) : null
      if (!title) return []
      const marks = markdownMarks(node.marks)
      return [{ type: 'text', text: title, ...(marks ? { marks } : {}) }]
    }

    // Its file and scripts have no Markdown form, so it leaves a note that it was there.
    case 'htmlBlock':
      return [paragraph(i18n.global.t('editorNote.html.exportPlaceholder'))]

    case 'pdfBlock': {
      const name = (typeof node.attrs?.name === 'string' ? node.attrs.name.trim() : '') || i18n.global.t('editorNote.pdf.untitled')
      const src = node.attrs?.src
      if (typeof src !== 'string' || !isStoredPdfRef(src)) return [paragraph(name)]
      return [{ type: 'paragraph', content: [{ type: 'text', text: name, marks: [{ type: 'link', attrs: { href: PDF_DIR + src } }] }] }]
    }

    case 'emoji': {
      const text = emojiText(node, context.options)
      if (!text) return []
      const marks = markdownMarks(node.marks)
      return [{ type: 'text', text, ...(marks ? { marks } : {}) }]
    }

    case 'callout':
      return [calloutQuote(node, context)]
  }

  const { marks: _marks, content: _content, ...rest } = node
  const result: JSONContent = rest
  // Checklists become plain bullet lists, without their ticks.
  if (node.type === 'taskList' || node.type === 'taskItem') {
    result.type = node.type === 'taskList' ? 'bulletList' : 'listItem'
    delete result.attrs
  }
  // Lettered and roman lists become numbered: Markdown only knows "1.", and most
  // viewers show "a." lines as plain text.
  if (node.type === 'orderedList' && node.attrs?.type) {
    const { type: _type, ...attrs } = node.attrs
    result.attrs = attrs
  }
  const marks = markdownMarks(node.marks)
  if (marks) result.marks = marks
  if (node.content) {
    let content = node.content.flatMap((child) => rewriteNode(child, context))
    // Empty lines between blocks are only spacing, which Markdown's blank lines
    // already give. Kept where they hold a place, like an empty list item or cell.
    if (SPACED_CONTAINERS.has(node.type ?? '')) content = content.filter((child) => !isEmptyParagraph(child))
    result.content = content
  }

  if (node.type === 'image') {
    const src = node.attrs?.src
    if (typeof src === 'string' && isStoredImageRef(src)) {
      result.attrs = { ...node.attrs, src: IMAGES_DIR + src }
    }
  }
  return [result]
}

// Markdown has no callout, so it becomes a quote that starts with its emoji: on its
// first line when that's a paragraph, else on a line of its own above the rest.
function calloutQuote(node: JSONContent, context: RewriteContext): JSONContent {
  const quote = rewriteNode({ type: 'blockquote', content: node.content ?? [] }, context)[0]
  const emoji = typeof node.attrs?.emoji === 'string' ? node.attrs.emoji : ''
  if (!emoji) return quote
  const content = [...(quote.content ?? [])]
  const first = content[0]
  if (first?.type === 'paragraph') {
    content[0] = { ...first, content: [{ type: 'text', text: `${emoji} ` }, ...(first.content ?? [])] }
  } else {
    content.unshift(paragraph(emoji))
  }
  return { ...quote, content }
}

// The document rewritten into what Markdown can say (see the top of this file).
export function prepareForMarkdown(doc: JSONContent, options: MarkdownExportOptions): JSONContent {
  const context: RewriteContext = { options, toc: tocList(collectHeadings(doc, options)) }
  return rewriteNode(doc, context)[0]
}

// The whole Markdown file: the page's title as its heading, then the note.
// `extensions` are the editor's, which say how each node is written.
export function noteToMarkdown(doc: JSONContent, extensions: AnyExtension[], options: MarkdownExportOptions): string {
  const manager = new MarkdownManager({ extensions })
  // Block by block, so each is set apart by exactly one blank line: some handlers
  // (tables) add line breaks of their own around what they write.
  const body = (prepareForMarkdown(doc, options).content ?? [])
    .map((block) => manager.serialize({ type: 'doc', content: [block] }).replace(/^\n+|\n+$/g, ''))
    .filter((block) => block.trim())
    .join('\n\n')
  const heading = `# ${escapeText(options.title.trim() || i18n.global.t('common.untitled'))}`
  return body ? `${heading}\n\n${body}\n` : `${heading}\n`
}

// -----------------------------------------------------------------------------
// File name
// -----------------------------------------------------------------------------

// Characters no file name may hold on Windows (the strictest of the platforms).
const INVALID_FILE_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g
// Names Windows reserves, with or without an extension.
const RESERVED_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i
// Long enough for any title someone would type; well within path limits.
const MAX_NAME_LENGTH = 120

// The export's file name: the page's title, made safe for the file system.
export function markdownFileName(title: string): string {
  let name = title.replace(INVALID_FILE_CHARS, ' ').replace(/\s+/g, ' ').trim()
  // Count characters, not UTF-16 units, so an emoji is never cut in half.
  const chars = Array.from(name)
  if (chars.length > MAX_NAME_LENGTH) name = chars.slice(0, MAX_NAME_LENGTH).join('').trim()
  // Windows drops trailing dots and spaces from a name.
  name = name.replace(/[. ]+$/, '')
  if (!name) name = i18n.global.t('common.untitled')
  if (RESERVED_NAME.test(name)) name = `_${name}`
  // The banner's cleanup deletes every `banner.*` file in the page's folder that
  // meta.json doesn't name (see features/media/banner.ts), so the export must not be one.
  if (/^banner(\.|$)/.test(name)) name = name.replace(/^banner/, 'banner_')
  return `${name}.md`
}
