import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Slice, Fragment, type Node } from '@tiptap/pm/model'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'

import { Column, ColumnList, canSetColumns, columnCleanup, deleteEmptyColumn, NoteDocument } from './Columns'

const schema = getSchema([StarterKit.configure({ document: false }), NoteDocument, ColumnList, Column])
const { doc, paragraph, blockquote, column, columnList } = schema.nodes

const p = (text = '') => paragraph.create(null, text ? schema.text(text) : null)
const col = (...blocks: Node[]) => column.create(null, blocks)
const cols = (...columns: Node[]) => columnList.create(null, columns)

const stateOf = (...blocks: Node[]) => EditorState.create({ doc: doc.create(null, blocks), plugins: [columnCleanup()] })

// The position of the first paragraph with this text.
function find(state: EditorState, text: string): number {
  let found = -1
  state.doc.descendants((node, pos) => {
    if (found === -1 && node.type === paragraph && node.textContent === text) found = pos
  })
  return found
}

const caretIn = (state: EditorState, text: string) =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(state, text) + 1)))

// The note as text: columns in brackets, split by a bar.
const show = (node: Node): string => {
  if (node.type === columnList) return `[${node.children.map(show).join(' | ')}]`
  if (node.type === column || node.type === doc) return node.children.map(show).join(' ')
  return node.textContent || '_'
}

describe('where columns can be', () => {
  it('is only directly in the note', () => {
    const list = cols(col(p('a')), col(p('b')))
    expect(() => doc.create(null, [list]).check()).not.toThrow()
    expect(() => blockquote.create(null, [list]).check()).toThrow()
    expect(() => column.create(null, [list]).check()).toThrow()
  })

  it('starts a new note and a new column with a paragraph', () => {
    expect(doc.createAndFill()?.firstChild?.type).toBe(paragraph)
    expect(column.createAndFill()?.firstChild?.type).toBe(paragraph)
  })

  it('keeps pasted columns out of a column', () => {
    const state = caretIn(stateOf(cols(col(p()), col(p('b')))), '')
    const pasted = new Slice(Fragment.from(cols(col(p('x')), col(p('y')))), 0, 0)
    const next = state.apply(state.tr.replaceSelection(pasted))
    next.doc.check()
    expect(next.doc.textContent).toContain('x')
    expect(next.doc.textContent).toContain('b')
  })

  it('can be made from a block in the note, not in a column or quote', () => {
    const state = stateOf(p('a'), cols(col(p('b')), col(p('c'))), blockquote.create(null, p('d')))
    expect(canSetColumns({ state: caretIn(state, 'a') })).toBe(true)
    expect(canSetColumns({ state: caretIn(state, 'b') })).toBe(false)
    expect(canSetColumns({ state: caretIn(state, 'd') })).toBe(false)
  })
})

describe('deleteEmptyColumn', () => {
  function backspace(state: EditorState) {
    let next = state
    const handled = deleteEmptyColumn(state, (tr) => { next = state.apply(tr) })
    next.doc.check()
    return { handled, text: show(next.doc), caret: next.selection.$from.parent.textContent }
  }

  it('removes the empty column and moves the caret to the one before', () => {
    const state = caretIn(stateOf(cols(col(p('a')), col(p()), col(p('c')))), '')
    expect(backspace(state)).toEqual({ handled: true, text: '[a | c]', caret: 'a' })
  })

  it('leaves no layout behind for a single column', () => {
    const state = caretIn(stateOf(p('x'), cols(col(p('a'), p('b')), col(p())), p('y')), '')
    expect(backspace(state)).toEqual({ handled: true, text: 'x a b y', caret: 'b' })
  })

  it('leaves a column with content, and text outside of columns, alone', () => {
    expect(backspace(caretIn(stateOf(cols(col(p('a')), col(p('b')))), 'b')).handled).toBe(false)
    expect(backspace(caretIn(stateOf(cols(col(p('a')), col(p(), p('b')))), '')).handled).toBe(false)
    expect(backspace(caretIn(stateOf(p(), p('a')), '')).handled).toBe(false)
  })
})

describe('empty columns', () => {
  const select = (state: EditorState, text: string) => show(caretIn(state, text).doc)

  it('are removed once the caret is elsewhere', () => {
    const state = caretIn(stateOf(cols(col(p('a')), col(p()), col(p('c'))), p('z')), '')
    expect(show(state.doc)).toBe('[a | _ | c] z')
    expect(select(state, 'c')).toBe('[a | c] z')
  })

  it('leave no layout behind when one column has content', () => {
    const state = caretIn(stateOf(p('x'), cols(col(p()), col(p('b'), p('c'))), p('z')), '')
    expect(select(state, 'z')).toBe('x b c z')
    expect(caretIn(state, 'c').selection.$from.parent.textContent).toBe('c')
  })

  it('are also those with several empty lines, but not with a block that shows', () => {
    const quote = blockquote.create(null, p())
    const state = stateOf(p('x'), cols(col(p('a')), col(p(), p()), col(quote)), p('z'))
    expect(select(state, 'z')).toBe('x [a | _] z')
  })

  it('leave one empty line when no column has content', () => {
    const next = caretIn(stateOf(cols(col(p()), col(p())), p('z')), 'z')
    next.doc.check()
    expect(show(next.doc)).toBe('_ z')
  })

  it('go in every layout of the note', () => {
    const list = () => cols(col(p('a')), col(p()), col(p('c')))
    expect(select(stateOf(list(), p('x'), list(), p('z')), 'z')).toBe('[a | c] x [a | c] z')
  })
})

describe('dragging the last block out of a column', () => {
  const dragged = (state: EditorState, text: string) =>
    state.apply(state.tr.setSelection(NodeSelection.create(state.doc, find(state, text))))

  // Moves the selected block to `at`, and selects it there as a drop does.
  function drop(state: EditorState, at: 'start' | 'end') {
    const tr = state.tr
    const { node } = state.selection as NodeSelection
    tr.deleteSelection()
    const pos = at === 'start' ? 0 : tr.doc.content.size
    tr.insert(pos, node)
    const next = state.apply(tr.setSelection(NodeSelection.create(tr.doc, pos)))
    next.doc.check()
    return show(next.doc)
  }

  it('removes the column', () => {
    const state = dragged(stateOf(cols(col(p('a')), col(p('b')), col(p('c'))), p('z')), 'b')
    expect(drop(state, 'end')).toBe('[a | c] z b')
  })

  it('removes the column when the block lands above the columns', () => {
    const state = dragged(stateOf(p('z'), cols(col(p('a')), col(p('b')))), 'b')
    expect(drop(state, 'start')).toBe('b z a')
  })
})
