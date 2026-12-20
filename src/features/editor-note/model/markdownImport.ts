import { Extension, type AnyExtension, type JSONContent } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import { Marked } from 'marked'

// Turns a Markdown file into a note, the reverse of markdownExport. The editor's
// extensions parse it (@tiptap/markdown reads each one's `parseMarkdown`). It also
// has two more tokenizers to support Obsidian's syntax. The result is
// then rewritten into the app's own nodes:
//   - a leading `# heading` becomes the page's title, else the file's name does
//   - YAML front matter and `%% comments %%` are left out
//   - `> [!type] title` (an Obsidian callout) becomes a callout with an emoji for
//     its type, and a quote starting with an emoji (what the export writes) one
//     with that emoji
//   - a ```mermaid fence becomes a diagram
//   - `==text==` gets the yellow background colour
//   - `[[page]]` becomes a page reference when `resolvePage` finds the page, else
//     its text
//   - `![[image.png]]` and `![[file.pdf]]` become an image or a PDF block
//   - single line breaks inside a paragraph are kept, as Obsidian shows them
//   - images and other blocks written inside a paragraph are moved out of it, onto
//     lines of their own between the paragraph's parts
// Nothing is dropped that has text: what has no node of its own stays as text.
//
// Images and PDFs keep the reference written in the file as their `src`. The
// caller copies each file into the new page (localAssetRefs lists them) and then
// puts in the stored names, or text for those it couldn't find (withAssets).

export interface MarkdownImportOptions {
  // The file's name without its extension, the title when the note has no leading
  // `# heading`.
  fileName: string
  // The page a wiki link points at, by its target with any `#heading` left out
  // (`Folder/Page` for `[[Folder/Page#Part|shown]]`), or null.
  resolvePage: (target: string) => string | null
}

export interface ImportedNote {
  title: string
  doc: JSONContent
}

// The background colour `==highlighted==` text gets: the bubble menu's yellow.
export const HIGHLIGHT_COLOR = '#eab308'

// The emoji a callout gets for each Obsidian callout type and its aliases.
const CALLOUT_EMOJI: Record<string, string> = {
  note: '📝',
  abstract: '📋', summary: '📋', tldr: '📋',
  info: 'ℹ️',
  todo: '☑️',
  tip: '💡', hint: '💡',
  important: '❗',
  success: '✅', check: '✅', done: '✅',
  question: '❓', help: '❓', faq: '❓',
  warning: '⚠️', caution: '⚠️', attention: '⚠️',
  failure: '❌', fail: '❌', missing: '❌',
  danger: '⚡', error: '⚡',
  bug: '🐛',
  example: '📑',
  quote: '💬', cite: '💬',
}

// For a callout type Obsidian doesn't know, which it shows like a note.
const DEFAULT_CALLOUT_EMOJI = CALLOUT_EMOJI.note

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'])
const PDF_EXTENSION = 'pdf'

// Blocks that Markdown writes inside a paragraph but the note keeps on their own line.
const LIFTED_BLOCKS = new Set(['image', 'pdfBlock', 'blockMath'])

// -----------------------------------------------------------------------------
// Before parsing
// -----------------------------------------------------------------------------

// YAML front matter: `---` on the first line, up to the next `---` (or `...`).
const FRONT_MATTER = /^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/

// A line that opens or closes a fenced code block.
const FENCE = /^ {0,3}(`{3,}|~{3,})/

// The text without its `%% comments %%`. A comment on lines of its own takes them
// along, so it leaves no blank line behind.
function withoutComments(text: string): string {
  return text.replace(/^[ \t]*%%(?:(?!%%)[\s\S])*%%[ \t]*(?:\n|$)/gm, '').replace(/%%(?:(?!%%)[\s\S])*%%/g, '')
}

// The text with its front matter and `%% comments %%` left out. Comments inside
// fenced code are code, so they stay.
function preprocess(markdown: string): string {
  const text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(FRONT_MATTER, '')

  const parts: { code: boolean, lines: string[] }[] = []
  let fence: string | null = null
  for (const line of text.split('\n')) {
    const match = FENCE.exec(line)
    if (fence === null && match) {
      fence = match[1]
      parts.push({ code: true, lines: [line] })
      continue
    }
    if (fence !== null) {
      parts[parts.length - 1].lines.push(line)
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = null
      continue
    }
    const last = parts[parts.length - 1]
    if (last && !last.code) last.lines.push(line)
    else parts.push({ code: false, lines: [line] })
  }

  return parts
    .map(({ code, lines }) => (code ? lines.join('\n') : withoutComments(lines.join('\n'))))
    .join('\n')
}

// -----------------------------------------------------------------------------
// Obsidian's syntax
// -----------------------------------------------------------------------------

// `[[target]]`, `[[target|shown text]]` and the embedded `![[target]]`. A table
// cell writes the bar as `\|`. Becomes a `wikiLink` node only the rewrite knows.
const WikiLinkSyntax = Extension.create({
  name: 'wikiLink',

  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start: (src: string) => src.search(/!?\[\[/),
    tokenize: (src) => {
      const match = /^(!?)\[\[([^[\]\n]+?)\]\]/.exec(src)
      if (!match) return undefined
      const [target, ...rest] = match[2].split(/\\?\|/)
      return {
        type: 'wikiLink',
        raw: match[0],
        embed: match[1] === '!',
        target: target.trim(),
        alias: rest.length > 0 ? rest.join('|').trim() : null,
      }
    },
  },

  parseMarkdown: (token) => ({
    type: 'wikiLink',
    attrs: { embed: token.embed, target: token.target, alias: token.alias },
  }),
})

// `==highlighted text==`, which gets the yellow background colour.
const HighlightSyntax = Extension.create({
  name: 'highlightSyntax',

  markdownTokenizer: {
    name: 'highlightSyntax',
    level: 'inline',
    start: (src: string) => src.indexOf('=='),
    tokenize: (src, _tokens, lexer) => {
      const match = /^==(?=[^\s=])([\s\S]*?[^\s=])==(?!=)/.exec(src)
      if (!match) return undefined
      return { type: 'highlightSyntax', raw: match[0], text: match[1], tokens: lexer.inlineTokens(match[1]) }
    },
  },

  parseMarkdown: (token, h) =>
    h.applyMark('textStyle', h.parseInline(token.tokens ?? []), { backgroundColor: HIGHLIGHT_COLOR }),
})

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function text(value: string, marks?: JSONContent['marks']): JSONContent {
  return { type: 'text', text: value, ...(marks && marks.length > 0 ? { marks } : {}) }
}

function paragraph(content: JSONContent[] = []): JSONContent {
  return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
}

function extensionOf(path: string): string {
  const name = path.split(/[/\\]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function baseName(path: string): string {
  const name = path.split(/[/\\]/).pop() ?? path
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

// Whether a link points at a file next to the note rather than at the web.
export function isLocalRef(src: string): boolean {
  return src.length > 0 && !/^[a-z][a-z0-9+.-]*:/i.test(src)
}

// The text a reader sees in inline content, for the title.
function plainText(nodes: JSONContent[] | undefined): string {
  return (nodes ?? [])
    .map((node) => {
      if (node.type === 'text') return node.text ?? ''
      if (node.type === 'hardBreak') return ' '
      if (node.type === 'wikiLink') return node.attrs?.alias || node.attrs?.target || ''
      return plainText(node.content)
    })
    .join('')
}

function isEmptyParagraph(node: JSONContent): boolean {
  return node.type === 'paragraph' && !node.content?.some((child) => child.type !== 'text' || child.text?.trim())
}

// A size written after the bar, `![[image.png|300]]` or `![alt|300x200](image.png)`:
// the width in pixels.
function widthOf(value: string | null | undefined): number | null {
  const match = /^(\d+)(?:x\d+)?$/.exec(value?.trim() ?? '')
  return match ? Number(match[1]) : null
}

// -----------------------------------------------------------------------------
// Rewriting the document
// -----------------------------------------------------------------------------

interface RewriteContext {
  options: MarkdownImportOptions
}

// A wiki link as the node it stands for: an image or PDF for an embedded file, a
// page reference for a page that's there, else its text.
function wikiLinkNode(node: JSONContent, context: RewriteContext): JSONContent {
  const target = String(node.attrs?.target ?? '')
  const alias = typeof node.attrs?.alias === 'string' ? node.attrs.alias : null
  const ext = extensionOf(target.replace(/#.*$/, ''))

  if (node.attrs?.embed && IMAGE_EXTENSIONS.has(ext)) {
    const width = widthOf(alias)
    return { type: 'image', attrs: { src: target, ...(width ? { width } : alias ? { alt: alias } : {}) } }
  }
  if (node.attrs?.embed && ext === PDF_EXTENSION) {
    const src = target.replace(/#.*$/, '')
    return { type: 'pdfBlock', attrs: { src, name: alias || baseName(src) } }
  }

  const page = target.replace(/#.*$/, '').replace(/\.md$/i, '').trim()
  const pageId = page ? context.options.resolvePage(page) : null
  if (pageId) return { type: 'pageReference', attrs: { pageId }, ...(node.marks ? { marks: node.marks } : {}) }
  return text(alias || target, node.marks)
}

// Line breaks inside a paragraph's text become hard breaks, keeping the text's marks.
function withHardBreaks(nodes: JSONContent[]): JSONContent[] {
  return nodes.flatMap((node) => {
    if (node.type !== 'text' || !node.text?.includes('\n')) return [node]
    return node.text.split('\n').flatMap((line, i) => [
      ...(i > 0 ? [{ type: 'hardBreak' }] : []),
      ...(line ? [text(line, node.marks)] : []),
    ])
  })
}

// Joins neighbouring text with the same marks, which the rewrite leaves apart (a
// wiki link that became text, say).
function mergeText(nodes: JSONContent[]): JSONContent[] {
  const result: JSONContent[] = []
  for (const node of nodes) {
    const last = result[result.length - 1]
    if (node.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])) {
      result[result.length - 1] = { ...last, text: (last.text ?? '') + (node.text ?? '') }
    } else if (node.type !== 'text' || node.text) {
      result.push(node)
    }
  }
  return result
}

// Leaves out the spaces and line breaks at both ends of a run of inline content.
function trimInline(nodes: JSONContent[]): JSONContent[] {
  const result = [...nodes]
  while (result.length > 0) {
    const first = result[0]
    if (first.type === 'hardBreak') result.shift()
    else if (first.type === 'text' && !first.text?.trim()) result.shift()
    else if (first.type === 'text') { result[0] = { ...first, text: first.text!.replace(/^\s+/, '') }; break }
    else break
  }
  while (result.length > 0) {
    const last = result[result.length - 1]
    if (last.type === 'hardBreak') result.pop()
    else if (last.type === 'text' && !last.text?.trim()) result.pop()
    else if (last.type === 'text') { result[result.length - 1] = { ...last, text: last.text!.replace(/\s+$/, '') }; break }
    else break
  }
  return result
}

// A paragraph or heading whose inline content holds blocks (images, PDFs, block
// equations), split into its text before, the block, and its text after.
function liftBlocks(node: JSONContent): JSONContent[] {
  const content = node.content ?? []
  if (!content.some((child) => LIFTED_BLOCKS.has(child.type ?? ''))) return [node]

  const result: JSONContent[] = []
  let run: JSONContent[] = []
  const flush = () => {
    const trimmed = trimInline(run)
    if (trimmed.length > 0) result.push({ ...node, content: trimmed })
    run = []
  }
  for (const child of content) {
    if (LIFTED_BLOCKS.has(child.type ?? '')) {
      flush()
      const { marks: _marks, ...block } = child
      result.push(block)
    } else {
      run.push(child)
    }
  }
  flush()
  return result
}

// An Obsidian callout, `[!type]` at the start of a quote (optionally folded, with
// `+` or `-`), and its title after it on the same line.
const CALLOUT_MARKER = /^\[!([\w-]+)\][+-]?[ \t]*/

// An emoji at the start of a quote, as the export writes a callout. Flags are two
// regional indicators.
const LEADING_EMOJI = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\uFE0F|\u20E3|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?)*)[ \t]+/u

// A quote as a callout when it is written as one, else the quote.
function calloutOf(quote: JSONContent): JSONContent {
  const [first, ...rest] = quote.content ?? []
  const lead = first?.type === 'paragraph' ? first.content?.[0] : undefined
  if (!lead || lead.type !== 'text' || !lead.text) return quote

  const marker = CALLOUT_MARKER.exec(lead.text)
  if (marker) {
    const emoji = CALLOUT_EMOJI[marker[1].toLowerCase()] ?? DEFAULT_CALLOUT_EMOJI
    const firstLine = [
      ...(lead.text.length > marker[0].length ? [text(lead.text.slice(marker[0].length), lead.marks)] : []),
      ...(first.content ?? []).slice(1),
    ]
    // The title runs to the first line break; the rest of the paragraph is the body.
    const breakAt = firstLine.findIndex((node) => node.type === 'hardBreak')
    const title = trimInline(breakAt === -1 ? firstLine : firstLine.slice(0, breakAt))
    const body = breakAt === -1 ? [] : trimInline(firstLine.slice(breakAt + 1))
    const content = [
      ...(title.length > 0 ? [paragraph(title.map((node) => bold(node)))] : []),
      ...(body.length > 0 ? [paragraph(body)] : []),
      ...rest,
    ]
    return { type: 'callout', attrs: { emoji }, content: content.length > 0 ? content : [paragraph()] }
  }

  const emoji = LEADING_EMOJI.exec(lead.text)
  if (emoji) {
    const remaining = lead.text.slice(emoji[0].length)
    const firstContent = trimInline([...(remaining ? [text(remaining, lead.marks)] : []), ...(first.content ?? []).slice(1)])
    const content = [...(firstContent.length > 0 ? [paragraph(firstContent)] : []), ...rest]
    return { type: 'callout', attrs: { emoji: emoji[1] }, content: content.length > 0 ? content : [paragraph()] }
  }

  return quote
}

function bold(node: JSONContent): JSONContent {
  if (node.type !== 'text' || node.marks?.some((mark) => mark.type === 'bold')) return node
  return { ...node, marks: [...(node.marks ?? []), { type: 'bold' }] }
}

function rewriteNode(node: JSONContent, context: RewriteContext): JSONContent[] {
  // The schema has no empty text, which the parser leaves now and then.
  if (node.type === 'text' && !node.text) return []
  if (node.type === 'wikiLink') return [wikiLinkNode(node, context)]

  if (node.type === 'codeBlock' && node.attrs?.language === 'mermaid') {
    const code = plainText(node.content)
    return [{ type: 'mermaidBlock', attrs: { code } }]
  }

  // A size in an image's alt text, as Obsidian writes it: `![alt|300](image.png)`.
  if (node.type === 'image' && typeof node.attrs?.alt === 'string' && node.attrs.alt.includes('|')) {
    const [alt, size] = [node.attrs.alt.slice(0, node.attrs.alt.lastIndexOf('|')), node.attrs.alt.slice(node.attrs.alt.lastIndexOf('|') + 1)]
    const width = widthOf(size)
    if (width) return [{ ...node, attrs: { ...node.attrs, alt: alt.trim() || null, width } }]
  }

  if (!node.content) return [node]
  let content = node.content.flatMap((child) => rewriteNode(child, context))
  if (node.type === 'paragraph' || node.type === 'heading') content = withHardBreaks(mergeText(content))
  const result = { ...node, content }

  if (node.type === 'paragraph' || node.type === 'heading') return liftBlocks(result)
  if (node.type === 'blockquote') return [calloutOf(result)]
  return [result]
}

// The title from a leading level-1 heading, which is then left out of the note.
function takeTitle(content: JSONContent[]): { title: string | null, content: JSONContent[] } {
  const start = content.findIndex((node) => !isEmptyParagraph(node))
  const first = content[start]
  if (first?.type !== 'heading' || first.attrs?.level !== 1) return { title: null, content }
  const title = plainText(first.content).trim()
  if (!title) return { title: null, content }
  return { title, content: content.slice(start + 1) }
}

// Leaves out empty paragraphs at both ends of the note.
function trimBlocks(content: JSONContent[]): JSONContent[] {
  let start = 0
  let end = content.length
  while (start < end && isEmptyParagraph(content[start])) start++
  while (end > start && isEmptyParagraph(content[end - 1])) end--
  return content.slice(start, end)
}

// -----------------------------------------------------------------------------
// Parsing
// -----------------------------------------------------------------------------

type MarkedInstance = NonNullable<ConstructorParameters<typeof MarkdownManager>[0]>['marked']

// Parses Markdown files into notes with the editor's `extensions` (see
// noteExtensions). Each importer has its own Markdown parser, so the tokenizers it
// adds don't reach any other.
export function createMarkdownImporter(extensions: AnyExtension[]) {
  const manager = new MarkdownManager({
    extensions: [...extensions, WikiLinkSyntax, HighlightSyntax],
    marked: new Marked() as unknown as MarkedInstance,
  })

  return (markdown: string, options: MarkdownImportOptions): ImportedNote => {
    const parsed = manager.parse(preprocess(markdown))
    const context: RewriteContext = { options }
    const rewritten = (parsed.content ?? []).flatMap((node) => rewriteNode(node, context))
    const { title, content } = takeTitle(rewritten)
    const blocks = trimBlocks(content)
    return {
      title: title ?? (options.fileName.trim() || ''),
      doc: { type: 'doc', content: blocks.length > 0 ? blocks : [paragraph()] },
    }
  }
}

// A note of the file's lines as plain text, for a file whose parsed note the
// editor couldn't open.
export function plainTextNote(markdown: string): JSONContent {
  const blocks = preprocess(markdown)
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => paragraph(withHardBreaks([text(block)])))
  return { type: 'doc', content: blocks.length > 0 ? blocks : [paragraph()] }
}

// -----------------------------------------------------------------------------
// Files
// -----------------------------------------------------------------------------

// The files next to the Markdown file that the note shows: the `src` of its images
// and PDF blocks that aren't web addresses.
export function localAssetRefs(node: JSONContent, refs = new Set<string>()): Set<string> {
  const src = node.attrs?.src
  if ((node.type === 'image' || node.type === 'pdfBlock') && typeof src === 'string' && isLocalRef(src)) refs.add(src)
  for (const child of node.content ?? []) localAssetRefs(child, refs)
  return refs
}

// The note with each local image and PDF pointing at its copy in the page's
// folder: `stored` gives the copy's name for each reference, or null when the file
// couldn't be copied, which leaves the reference as text.
export function withAssets(node: JSONContent, stored: Map<string, string | null>): JSONContent {
  const src = node.attrs?.src
  if ((node.type === 'image' || node.type === 'pdfBlock') && typeof src === 'string' && isLocalRef(src)) {
    const name = stored.get(src)
    if (name) return { ...node, attrs: { ...node.attrs, src: name } }
    const label = typeof node.attrs?.alt === 'string' && node.attrs.alt ? `${node.attrs.alt} (${src})` : src
    return paragraph([text(label)])
  }
  if (!node.content) return node
  return { ...node, content: node.content.map((child) => withAssets(child, stored)) }
}
