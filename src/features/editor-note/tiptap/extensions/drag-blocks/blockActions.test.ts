import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import type { Node } from '@tiptap/pm/model'

vi.mock('../whiteboard-block/whiteboardBlockStore', () => ({ withCopiedBoards: vi.fn() }))
vi.mock('../page-context/PageContext', () => ({ currentPageUuid: vi.fn() }))

import { Column, ColumnList, NoteDocument } from '../columns/Columns'
import { blockAtCaret, moveBlock } from './blockActions'

const schema = getSchema([StarterKit.configure({ document: false }), NoteDocument, ColumnList, Column, Table, TableRow, TableCell, TableHeader])
const { doc, column, columnList, paragraph, bulletList, listItem, blockquote, horizontalRule, table, tableRow, tableCell } = schema.nodes

const p = (text: string) => paragraph.create(null, schema.text(text))
const li = (text: string, ...more: Node[]) => listItem.create(null, [p(text), ...more])
const ul = (...items: Node[]) => bulletList.create(null, items)
const cols = (...columns: Node[][]) => columnList.create(null, columns.map((blocks) => column.create(null, blocks)))

// The editor with the caret right before `text`.
function caretAt(text: string, ...blocks: Node[]) {
  const state = EditorState.create({ doc: doc.create(null, blocks) })
  let at = -1
  state.doc.descendants((node, pos) => { if (node.isText && node.text === text) at = pos })
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)))
}

function move(state: EditorState, direction: -1 | 1) {
  let next = state
  const moved = moveBlock(state, direction, (tr) => { next = state.apply(tr) })
  next.doc.check()
  return { moved, next, text: next.doc.textBetween(0, next.doc.content.size, ' ') }
}

describe('blockAtCaret', () => {
  it('is the item in a list, not its paragraph', () => {
    expect(blockAtCaret(caretAt('b', ul(li('a'), li('b'))))?.node.type).toBe(listItem)
  })

  it('is the whole list when it has one item', () => {
    expect(blockAtCaret(caretAt('a', p('x'), ul(li('a'))))?.node.type).toBe(bulletList)
  })

  it('is the whole table from inside a cell', () => {
    const cells = table.create(null, tableRow.create(null, [tableCell.create(null, p('a')), tableCell.create(null, p('b'))]))
    expect(blockAtCaret(caretAt('b', p('x'), cells))?.node.type).toBe(table)
  })

  it('is the only block in a column, not the column', () => {
    expect(blockAtCaret(caretAt('b', cols([p('a')], [p('b')])))?.node.type).toBe(paragraph)
  })

  it('is a selected block without text', () => {
    const state = EditorState.create({ doc: doc.create(null, [p('a'), horizontalRule.create()]) })
    const selected = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 3)))
    expect(blockAtCaret(selected)?.node.type).toBe(horizontalRule)
  })
})

describe('moveBlock', () => {
  it('moves a paragraph up and down, and the caret with it', () => {
    const up = move(caretAt('b', p('a'), p('b'), p('c')), -1)
    expect(up.text).toBe('b a c')
    expect(up.next.selection.$from.parent.textContent).toBe('b')

    const down = move(caretAt('b', p('a'), p('b'), p('c')), 1)
    expect(down.text).toBe('a c b')
    expect(down.next.selection.$from.parent.textContent).toBe('b')
  })

  it('keeps a selected block selected', () => {
    const state = EditorState.create({ doc: doc.create(null, [horizontalRule.create(), p('a')]) })
    const { next } = move(state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 0))), 1)
    expect(next.doc.lastChild?.type).toBe(horizontalRule)
    expect((next.selection as NodeSelection).node.type).toBe(horizontalRule)
  })

  it('moves an item within its list', () => {
    const { next, text } = move(caretAt('b', p('x'), ul(li('a'), li('b'))), -1)
    expect(text).toBe('x b a')
    expect(next.doc.childCount).toBe(2)
  })

  it('moves the whole list from its first item', () => {
    expect(move(caretAt('a', p('x'), ul(li('a'), li('b'))), -1).text).toBe('a b x')
  })

  it('never puts a nested list before the text of its item', () => {
    const { next, text } = move(caretAt('b', ul(li('x'), li('a', ul(li('b'))))), -1)
    expect(text).toBe('a b x')
    expect(next.doc.childCount).toBe(1)
  })

  it('moves what a block is in when the block is at its edge', () => {
    expect(move(caretAt('b', blockquote.create(null, [p('a'), p('b')]), p('x')), 1).text).toBe('x a b')
  })

  it('moves a block within its column, and the whole layout from its edge', () => {
    expect(move(caretAt('c', p('x'), cols([p('a')], [p('b'), p('c')])), -1).text).toBe('x a c b')
    expect(move(caretAt('b', p('x'), cols([p('a')], [p('b'), p('c')])), -1).text).toBe('a b c x')
  })

  it('does nothing at the edge of the note', () => {
    expect(move(caretAt('a', p('a'), p('b')), -1)).toMatchObject({ moved: false, text: 'a b' })
  })
})
