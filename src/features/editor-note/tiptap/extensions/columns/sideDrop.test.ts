import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import type { Node } from '@tiptap/pm/model'
import { EditorState, NodeSelection } from '@tiptap/pm/state'

vi.mock('@/shared/screen', () => ({ isNarrowScreen: { value: false } }))

import { Column, ColumnList, columnCleanup, NoteDocument } from './Columns'
import { dropBeside } from './dropBeside'
import { sideIndexAt, sideLineX } from './SideDrop'

const schema = getSchema([StarterKit.configure({ document: false }), NoteDocument, ColumnList, Column])
const { doc, paragraph, heading, blockquote, bulletList, listItem, column, columnList } = schema.nodes

const p = (text = '') => paragraph.create(null, text ? schema.text(text) : null)
const ul = (...items: string[]) => bulletList.create(null, items.map((text) => listItem.create(null, p(text))))
const col = (...blocks: Node[]) => column.create(null, blocks)
const cols = (...columns: Node[]) => columnList.create(null, columns)

// The note as text: columns in brackets split by a bar, lists in parentheses.
const show = (node: Node): string => {
  if (node.type === columnList) return `[${node.children.map(show).join(' | ')}]`
  if (node.type === column || node.type === doc) return node.children.map(show).join(' ')
  if (node.type === bulletList) return `(${node.children.map((item) => item.textContent).join(' ')})`
  return node.textContent || '_'
}

// Drags the innermost block of type `type` with this text beside the `block`th block of
// the note, to become column `index` there. Null when it can't go there.
function drag(blocks: Node[], text: string, [block, index]: [number, number], { type = paragraph, moved = true } = {}) {
  const state = EditorState.create({ doc: doc.create(null, blocks), plugins: [columnCleanup()] })
  let from = -1
  state.doc.descendants((node, pos) => { if (node.type === type && node.textContent === text) from = pos })
  const pos = blocks.slice(0, block).reduce((sum, node) => sum + node.nodeSize, 0)

  const tr = dropBeside(state, NodeSelection.create(state.doc, from), { pos, index }, moved)
  if (!tr) return null
  const next = state.apply(tr)
  next.doc.check()
  expect(next.selection.$from.nodeAfter?.textContent).toBe(text)
  return show(next.doc)
}

describe('dropping a block beside another', () => {
  it('puts the two in columns, on the side it was dropped', () => {
    expect(drag([p('a'), p('b'), p('c')], 'c', [0, 1])).toBe('[a | c] b')
    expect(drag([p('a'), p('b'), p('c')], 'c', [0, 0])).toBe('[c | a] b')
    expect(drag([p('a'), p('b'), p('c')], 'a', [1, 1])).toBe('[b | a] c')
    expect(drag([p('a'), p('b'), p('c')], 'a', [2, 0])).toBe('b [a | c]')
  })

  it('leaves the block where it was when it is copied', () => {
    expect(drag([p('a'), p('b')], 'b', [0, 1], { moved: false })).toBe('[a | b] b')
  })

  it('takes a block out of a column, and the column with its last block', () => {
    expect(drag([p('x'), cols(col(p('a')), col(p('b'), p('c')))], 'c', [0, 1])).toBe('[x | c] [a | b]')
    expect(drag([p('x'), cols(col(p('a')), col(p('b')), col(p('c')))], 'b', [0, 1])).toBe('[x | b] [a | c]')
    expect(drag([p('x'), cols(col(p('a')), col(p('b')))], 'b', [0, 1])).toBe('[x | b] a')
  })

  it('puts a list item in a list of its own', () => {
    expect(drag([p('x'), ul('a', 'b')], 'b', [0, 1], { type: listItem })).toBe('[x | (b)] (a)')
    expect(drag([ul('a', 'b')], 'b', [0, 1], { type: listItem })).toBe('[(a) | (b)]')
  })

  it('does nothing beside the block itself or what holds only it', () => {
    expect(drag([p('a'), p('b')], 'a', [0, 1])).toBeNull()
    expect(drag([blockquote.create(null, p('a')), p('b')], 'a', [0, 1])).toBeNull()
  })

  it('makes no column of an empty line', () => {
    expect(drag([p(), p('b')], 'b', [0, 1])).toBeNull()
    expect(drag([heading.create(), p('b')], 'b', [0, 1])).toBeNull()
    expect(drag([p('a'), p()], '', [0, 1])).toBeNull()
  })
})

describe('dropping a block beside a column', () => {
  const two = () => cols(col(p('a')), col(p('b')))
  const three = () => cols(col(p('a')), col(p('b')), col(p('c')))

  it('adds a column there', () => {
    expect(drag([two(), p('x')], 'x', [0, 0])).toBe('[x | a | b]')
    expect(drag([p('x'), two()], 'x', [1, 1])).toBe('[a | x | b]')
    expect(drag([two(), p('x')], 'x', [0, 2])).toBe('[a | b | x]')
  })

  it('never adds a fourth', () => {
    for (const index of [0, 1, 2, 3]) {
      expect(drag([three(), p('x')], 'x', [0, index])).toBeNull()
      expect(drag([three(), p('x')], 'x', [0, index], { moved: false })).toBeNull()
    }
    expect(drag([cols(col(p('a'), p('x')), col(p('b')), col(p('c')))], 'x', [0, 3])).toBeNull()
  })

  it('splits a column in two', () => {
    expect(drag([cols(col(p('a'), p('x')), col(p('b')))], 'x', [0, 1])).toBe('[a | x | b]')
  })

  it('moves a column with a single block, also among three', () => {
    expect(drag([three()], 'a', [0, 3])).toBe('[b | c | a]')
    expect(drag([three()], 'c', [0, 0])).toBe('[c | a | b]')
    expect(drag([two()], 'b', [0, 0])).toBe('[b | a]')
  })

  it('keeps the width of a column that is moved, and gives a new one an equal share', () => {
    const wide = (width: number, text: string) => column.create({ width }, p(text))
    const widths = (blocks: Node[], text: string, index: number) => {
      const state = EditorState.create({ doc: doc.create(null, blocks) })
      let from = -1
      state.doc.descendants((node, pos) => { if (node.type === paragraph && node.textContent === text) from = pos })
      const tr = dropBeside(state, NodeSelection.create(state.doc, from), { pos: 0, index }, true)
      return tr?.doc.firstChild?.children.map((child) => [child.textContent, child.attrs.width])
    }
    const list = () => cols(wide(1.5, 'a'), wide(0.5, 'b'))
    expect(widths([list()], 'a', 2)).toEqual([['b', 0.5], ['a', 1.5]])
    expect(widths([list(), p('x')], 'x', 1)).toEqual([['a', 1.5], ['x', 1], ['b', 0.5]])
  })

  it('does nothing where that column already is', () => {
    expect(drag([three()], 'b', [0, 1])).toBeNull()
    expect(drag([three()], 'b', [0, 2])).toBeNull()
  })
})

describe('the edges', () => {
  const block = [{ left: 100, right: 800 }]
  const columns = [{ left: 100, right: 400 }, { left: 464, right: 764 }]

  it('are inside a block, and right of it, but not in the gutter on its left', () => {
    expect(sideIndexAt(80, block)).toBeNull()
    expect(sideIndexAt(110, block)).toBe(0)
    expect(sideIndexAt(400, block)).toBeNull()
    expect(sideIndexAt(790, block)).toBe(1)
    expect(sideIndexAt(830, block)).toBe(1)
  })

  it('split the gap between columns, leaving its right half to the drag handle', () => {
    expect(sideIndexAt(390, columns)).toBe(1)
    expect(sideIndexAt(420, columns)).toBe(1)
    expect(sideIndexAt(445, columns)).toBeNull()
    expect(sideIndexAt(470, columns)).toBe(1)
    expect(sideIndexAt(600, columns)).toBeNull()
    expect(sideIndexAt(760, columns)).toBe(2)
  })

  it('show the line in the middle of a gap, or just outside', () => {
    expect([0, 1, 2].map((index) => sideLineX(index, columns))).toEqual([92, 432, 772])
  })
})
