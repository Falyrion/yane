/* eslint-disable no-restricted-imports -- The content checks need the editors' own
   extensions and formats and the page meta parser, which no feature exports for tests. */
import { describe, expect, it, vi } from 'vitest'
import { getSchema, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { TextStyle, Color, BackgroundColor } from '@tiptap/extension-text-style'
import { TaskList } from '@tiptap/extension-list'
import TextAlign from '@tiptap/extension-text-align'

// The node views and the emoji menu are Vue components, which the test runner
// doesn't load.
vi.mock('@/features/editor-note/tiptap/extensions/callout/EditorCallout.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/code-block/EditorCodeBlock.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/math/EditorBlockMath.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/mermaid-block/EditorMermaidBlock.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/table-of-contents/EditorTocBlock.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/timeline-block/EditorTimelineBlock.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/emoji/suggestion', () => ({ suggestion: {} }))
// The scene format reads the empty board from here, and the rest is Vue components too.
vi.mock('@/features/pages', () => ({
  WHITEBOARD_INITIAL_CONTENT: JSON.stringify({ version: 1, items: [] }),
}))

import { BulletList, OrderedList, TaskItem } from '@/features/editor-note/tiptap/extensions/list-join/ListJoin'
import { Callout } from '@/features/editor-note/tiptap/extensions/callout/Callout'
import { CodeBlock } from '@/features/editor-note/tiptap/extensions/code-block/CodeBlock'
import { Emoji } from '@/features/editor-note/tiptap/extensions/emoji/Emoji'
import { Mathematics } from '@/features/editor-note/tiptap/extensions/math/Mathematics'
import { MermaidBlock } from '@/features/editor-note/tiptap/extensions/mermaid-block/MermaidBlock'
import { Table } from '@/features/editor-note/tiptap/extensions/table/Table'
import { TocBlock } from '@/features/editor-note/tiptap/extensions/table-of-contents/TocBlock'
import { TimelineBlock } from '@/features/editor-note/tiptap/extensions/timeline-block/TimelineBlock'
import { itemBounds } from '@/features/editor-whiteboard/items/registry'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import { isScene, parseScene } from '@/features/editor-whiteboard/model/scene'
import { parseMeta } from '@/features/pages/model/pageFile'

// Every template folder's files, so a new template is checked without being listed here.
const metas = import.meta.glob<string>('./built-in/*/meta.json', { query: '?raw', import: 'default', eager: true })
const contents = import.meta.glob<string>('./built-in/*/content.json', { query: '?raw', import: 'default', eager: true })

// The note editor's blocks (TipTapEditor.vue) that a template may use. A template
// using any other block fails the check below with an unknown node type: add its
// extension here if it's allowed.
const schema = getSchema([
  StarterKit.configure({ codeBlock: false, bulletList: false, orderedList: false }),
  Subscript,
  Superscript,
  TextStyle,
  Color,
  BackgroundColor,
  CodeBlock,
  Emoji,
  Table,
  Callout,
  ...Mathematics,
  MermaidBlock,
  TocBlock,
  TimelineBlock,
  BulletList,
  OrderedList,
  TaskList,
  TaskItem.configure({ nested: true }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
])

// Blocks that point at files in the page folder or at another page's uuid. A
// template is copied without files into a page with a new uuid, so they'd break.
const NEEDS_FILES = ['image', 'pdfBlock', 'htmlBlock', 'whiteboardBlock', 'pageReference']

// The same for a whiteboard's items.
const ITEMS_NEEDING_FILES = ['image', 'pageReference']

function nodeTypes(node: JSONContent, acc = new Set<string>()): Set<string> {
  if (node.type) acc.add(node.type)
  for (const child of node.content ?? []) nodeTypes(child, acc)
  return acc
}

const folderOf = (path: string) => path.split('/').at(-2)!

const templates = Object.entries(metas).map(([path, meta]) => ({
  name: folderOf(path),
  meta,
  content: contents[path.replace('meta.json', 'content.json')],
  type: parseMeta(meta)?.type,
}))

it('has both files in every template folder', () => {
  expect(templates.length).toBeGreaterThan(0)
  expect(Object.keys(contents).map(folderOf).sort()).toEqual(Object.keys(metas).map(folderOf).sort())
})

describe.each(templates)('the $name template', ({ meta }) => {
  it('has a valid meta.json without a banner', () => {
    const parsed = parseMeta(meta)
    expect(parsed).not.toBeNull()
    expect(parsed?.title).not.toBe('')
    expect(parsed?.banner).toBeUndefined()
  })
})

describe.each(templates.filter(({ type }) => type === 'note'))('the $name note template', ({ content }) => {
  it('is a note the editor can open', () => {
    const doc = JSON.parse(content) as JSONContent
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow()
  })

  it('uses no block that needs files or other pages', () => {
    const types = nodeTypes(JSON.parse(content) as JSONContent)
    expect(NEEDS_FILES.filter((name) => types.has(name))).toEqual([])
  })
})

// There may be no whiteboard template yet, and describe.each runs nothing for an
// empty list.
describe.each(templates.filter(({ type }) => type === 'whiteboard'))('the $name whiteboard template', ({ content }) => {
  it('is a board the editor can open', () => {
    expect(isScene(JSON.parse(content))).toBe(true)
    const unusable = parseScene(content).items.filter((item: BoardItem) => itemBounds(item) === null)
    expect(unusable).toEqual([])
  })

  it('uses no item that needs files or other pages', () => {
    const types = parseScene(content).items.map((item: BoardItem) => item.type)
    expect(types.filter((type) => ITEMS_NEEDING_FILES.includes(type))).toEqual([])
  })
})
