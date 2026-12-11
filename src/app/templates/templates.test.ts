/* eslint-disable no-restricted-imports -- The schema check needs the note editor's own
   extensions and the page meta parser, which no feature exports for tests. */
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
vi.mock('@/features/editor-note/tiptap/extensions/table-of-contents/EditorTocBlock.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/timeline-block/EditorTimelineBlock.vue', () => ({ default: {} }))
vi.mock('@/features/editor-note/tiptap/extensions/emoji/suggestion', () => ({ suggestion: {} }))

import { BulletList, OrderedList, TaskItem } from '@/features/editor-note/tiptap/extensions/list-join/ListJoin'
import { Callout } from '@/features/editor-note/tiptap/extensions/callout/Callout'
import { CodeBlock } from '@/features/editor-note/tiptap/extensions/code-block/CodeBlock'
import { Emoji } from '@/features/editor-note/tiptap/extensions/emoji/Emoji'
import { Mathematics } from '@/features/editor-note/tiptap/extensions/math/Mathematics'
import { Table } from '@/features/editor-note/tiptap/extensions/table/Table'
import { TocBlock } from '@/features/editor-note/tiptap/extensions/table-of-contents/TocBlock'
import { TimelineBlock } from '@/features/editor-note/tiptap/extensions/timeline-block/TimelineBlock'
import { parseMeta } from '@/features/pages/model/pageFile'

import welcomeMeta from './welcome/meta.json?raw'
import welcomeContent from './welcome/content.json?raw'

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

function nodeTypes(node: JSONContent, acc = new Set<string>()): Set<string> {
  if (node.type) acc.add(node.type)
  for (const child of node.content ?? []) nodeTypes(child, acc)
  return acc
}

const TEMPLATES = [
  { name: 'welcome', type: 'note', meta: welcomeMeta, content: welcomeContent },
]

describe.each(TEMPLATES)('the $name template', ({ type, meta, content }) => {
  it('has a valid meta.json without a banner', () => {
    const parsed = parseMeta(meta)
    expect(parsed).not.toBeNull()
    expect(parsed?.type).toBe(type)
    expect(parsed?.banner).toBeUndefined()
  })

  it('is a note the editor can open', () => {
    const doc = JSON.parse(content) as JSONContent
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow()
  })

  it('uses no block that needs files or other pages', () => {
    const types = nodeTypes(JSON.parse(content) as JSONContent)
    expect(NEEDS_FILES.filter((name) => types.has(name))).toEqual([])
  })
})
