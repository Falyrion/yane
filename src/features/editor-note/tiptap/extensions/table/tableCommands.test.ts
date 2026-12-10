import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorState, type Command } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { CellSelection } from '@tiptap/pm/tables'
import { Table } from './Table'
import {
  addLinesAtEnd,
  cellSelectionRect,
  clearCells,
  deleteLine,
  duplicateLine,
  insertLine,
  isHeaderLine,
  lineHasCrossingCells,
  lineRect,
  moveLine,
  removableLinesAtEnd,
  removeEmptyLinesAtEnd,
  selectLine,
  setCellsAttrs,
  sortByColumn,
  tableAt,
} from './tableCommands'

const schema = getSchema([StarterKit, Table])

// The table always starts the document, so its position is 0.
const TABLE = 0

type CellSpec = string | { text?: string; header?: boolean; colspan?: number; rowspan?: number; attrs?: Record<string, unknown> }

function cell(spec: CellSpec, headerRow: boolean) {
  const s = typeof spec === 'string' ? { text: spec } : spec
  const type = s.header ?? headerRow ? schema.nodes.tableHeader : schema.nodes.tableCell
  const paragraph = schema.nodes.paragraph.create(null, s.text ? schema.text(s.text) : null)
  return type.create({ colspan: s.colspan ?? 1, rowspan: s.rowspan ?? 1, ...s.attrs }, paragraph)
}

/** A document holding one table (and a paragraph after it). The first row is a header row unless told otherwise. */
function stateFor(rows: CellSpec[][], { headerRow = true } = {}) {
  const table = schema.nodes.table.create(
    null,
    rows.map((row, r) => schema.nodes.tableRow.create(null, row.map((c) => cell(c, headerRow && r === 0)))),
  )
  return EditorState.create({ doc: schema.nodes.doc.create(null, [table, schema.nodes.paragraph.create()]) })
}

function run(state: EditorState, command: Command) {
  let next = state
  const ok = command(state, (tr) => {
    next = state.apply(tr)
  })
  return { ok, state: next }
}

// The table's text, row by row (one entry per cell node, so merged cells appear once).
function grid(state: EditorState): string[][] {
  const rows: string[][] = []
  state.doc.child(0).forEach((row) => {
    const cells: string[] = []
    row.forEach((c) => cells.push(c.textContent))
    rows.push(cells)
  })
  return rows
}

// 'h' for a header cell, 'c' for a normal one.
function kinds(state: EditorState): string[] {
  const rows: string[] = []
  state.doc.child(0).forEach((row) => {
    let line = ''
    row.forEach((c) => (line += c.type.name === 'tableHeader' ? 'h' : 'c'))
    rows.push(line)
  })
  return rows
}

function cellNode(state: EditorState, row: number, col: number): PMNode {
  return state.doc.child(0).child(row).child(col)
}

const table3x3 = () =>
  stateFor([
    ['A', 'B', 'C'],
    ['a1', 'b1', 'c1'],
    ['a2', 'b2', 'c2'],
  ])

describe('Table extension', () => {
  it('adds vertical alignment and background color to both cell types', () => {
    for (const name of ['tableCell', 'tableHeader']) {
      const attrs = schema.nodes[name].spec.attrs!
      expect(attrs).toHaveProperty('align')
      expect(attrs).toHaveProperty('verticalAlign')
      expect(attrs).toHaveProperty('backgroundColor')
    }
  })
})

describe('locating', () => {
  it('finds the table and tells header lines apart', () => {
    const state = table3x3()
    const table = tableAt(state.doc, TABLE)!
    expect(table.map.width).toBe(3)
    expect(isHeaderLine(table, 'row', 0)).toBe(true)
    expect(isHeaderLine(table, 'row', 1)).toBe(false)
    expect(isHeaderLine(table, 'col', 0)).toBe(false)
    expect(tableAt(state.doc, table.node.nodeSize)).toBeNull()
  })

  it('spots merged cells crossing a line', () => {
    const state = stateFor([
      ['A', 'B'],
      [{ text: 'x', rowspan: 2 }, 'y'],
      ['z'],
    ])
    const table = tableAt(state.doc, TABLE)!
    expect(lineHasCrossingCells(table, 'row', 0)).toBe(false)
    expect(lineHasCrossingCells(table, 'row', 1)).toBe(true)
    expect(lineHasCrossingCells(table, 'row', 2)).toBe(true)
    expect(lineHasCrossingCells(table, 'col', 0)).toBe(false)
  })
})

describe('selectLine', () => {
  it('selects a whole row or column', () => {
    const row = run(table3x3(), selectLine(TABLE, 'row', 1)).state.selection as CellSelection
    expect(row).toBeInstanceOf(CellSelection)
    expect(row.isRowSelection()).toBe(true)
    const col = run(table3x3(), selectLine(TABLE, 'col', 2)).state.selection as CellSelection
    expect(col.isColSelection()).toBe(true)
    expect(cellSelectionRect(run(table3x3(), selectLine(TABLE, 'col', 2)).state)!.rect).toEqual({ left: 2, right: 3, top: 0, bottom: 3 })
  })

  it('refuses an index outside the table', () => {
    expect(run(table3x3(), selectLine(TABLE, 'row', 3)).ok).toBe(false)
    expect(run(table3x3(), selectLine(TABLE, 'col', -1)).ok).toBe(false)
  })
})

describe('insertLine', () => {
  it('inserts an empty row above or below', () => {
    expect(grid(run(table3x3(), insertLine(TABLE, 'row', 1, 'before')).state)).toEqual([
      ['A', 'B', 'C'],
      ['', '', ''],
      ['a1', 'b1', 'c1'],
      ['a2', 'b2', 'c2'],
    ])
    const below = run(table3x3(), insertLine(TABLE, 'row', 0, 'after')).state
    expect(grid(below)[1]).toEqual(['', '', ''])
    // A row inserted below the header row is a normal row.
    expect(kinds(below)).toEqual(['hhh', 'ccc', 'ccc', 'ccc'])
  })

  it('inserts an empty column left or right', () => {
    expect(grid(run(table3x3(), insertLine(TABLE, 'col', 2, 'after')).state)).toEqual([
      ['A', 'B', 'C', ''],
      ['a1', 'b1', 'c1', ''],
      ['a2', 'b2', 'c2', ''],
    ])
    expect(grid(run(table3x3(), insertLine(TABLE, 'col', 0, 'before')).state)[1]).toEqual(['', 'a1', 'b1', 'c1'])
  })
})

describe('moveLine', () => {
  it('moves a row down and a column left', () => {
    expect(grid(run(table3x3(), moveLine(TABLE, 'row', 1, 2)).state).map((r) => r[0])).toEqual(['A', 'a2', 'a1'])
    expect(grid(run(table3x3(), moveLine(TABLE, 'col', 2, 1)).state)[0]).toEqual(['A', 'C', 'B'])
  })

  it('selects the moved line', () => {
    const selection = run(table3x3(), moveLine(TABLE, 'col', 0, 2)).state.selection as CellSelection
    expect(selection.isColSelection()).toBe(true)
  })

  it('refuses a move past the edge or onto itself', () => {
    expect(run(table3x3(), moveLine(TABLE, 'row', 2, 3)).ok).toBe(false)
    expect(run(table3x3(), moveLine(TABLE, 'row', 1, 1)).ok).toBe(false)
  })
})

describe('duplicateLine', () => {
  it('copies a row below itself, content and formatting included', () => {
    const start = stateFor([
      ['A', 'B'],
      [{ text: 'x', attrs: { backgroundColor: '#ef4444', align: 'center' } }, 'y'],
    ])
    const state = run(start, duplicateLine(TABLE, 'row', 1)).state
    expect(grid(state)).toEqual([
      ['A', 'B'],
      ['x', 'y'],
      ['x', 'y'],
    ])
    expect(cellNode(state, 2, 0).attrs).toMatchObject({ backgroundColor: '#ef4444', align: 'center' })
  })

  it('copies a column right of itself', () => {
    expect(grid(run(table3x3(), duplicateLine(TABLE, 'col', 1)).state)).toEqual([
      ['A', 'B', 'B', 'C'],
      ['a1', 'b1', 'b1', 'c1'],
      ['a2', 'b2', 'b2', 'c2'],
    ])
  })

  it('turns the copy of the header row into a normal row', () => {
    expect(kinds(run(table3x3(), duplicateLine(TABLE, 'row', 0)).state)).toEqual(['hhh', 'ccc', 'ccc', 'ccc'])
  })

  it('keeps the header column cell in a copied header row', () => {
    const start = stateFor([
      ['A', 'B'],
      [{ text: 'a', header: true }, 'b'],
    ])
    expect(kinds(run(start, duplicateLine(TABLE, 'row', 0)).state)).toEqual(['hh', 'hc', 'hc'])
  })

  it('refuses a row a merged cell crosses', () => {
    const start = stateFor([
      ['A', 'B'],
      [{ text: 'x', rowspan: 2 }, 'y'],
      ['z'],
    ])
    expect(run(start, duplicateLine(TABLE, 'row', 1)).ok).toBe(false)
  })
})

describe('deleteLine', () => {
  it('removes a row or a column', () => {
    expect(grid(run(table3x3(), deleteLine(TABLE, 'row', 1)).state).map((r) => r[0])).toEqual(['A', 'a2'])
    expect(grid(run(table3x3(), deleteLine(TABLE, 'col', 0)).state)[0]).toEqual(['B', 'C'])
  })

  it('deletes the whole table with its last row', () => {
    const state = run(stateFor([['only']]), deleteLine(TABLE, 'row', 0)).state
    expect(state.doc.child(0).type.name).toBe('paragraph')
  })
})

describe('adding and removing lines at the end', () => {
  it('appends several rows or columns', () => {
    const rows = run(table3x3(), addLinesAtEnd(TABLE, 'row', 2)).state
    expect(grid(rows)).toHaveLength(5)
    expect(kinds(rows)[4]).toBe('ccc')
    expect(grid(run(table3x3(), addLinesAtEnd(TABLE, 'col', 3)).state)[0]).toHaveLength(6)
  })

  it('removes only the empty lines at the end', () => {
    const start = stateFor([
      ['A', 'B', ''],
      ['a', '', ''],
      ['', '', ''],
      ['', '', ''],
    ])
    const table = tableAt(start.doc, TABLE)!
    expect(removableLinesAtEnd(table, 'row')).toBe(2)
    expect(removableLinesAtEnd(table, 'col')).toBe(1)

    expect(grid(run(start, removeEmptyLinesAtEnd(TABLE, 'row', 5)).state)).toHaveLength(2)
    expect(grid(run(start, removeEmptyLinesAtEnd(TABLE, 'row', 1)).state)).toHaveLength(3)
    expect(grid(run(start, removeEmptyLinesAtEnd(TABLE, 'col', 3)).state)[0]).toEqual(['A', 'B'])
  })

  it('never removes the last line or a non-empty one', () => {
    expect(run(stateFor([[''], ['']], { headerRow: false }), removeEmptyLinesAtEnd(TABLE, 'row', 9)).state.doc.child(0).childCount).toBe(1)
    expect(run(table3x3(), removeEmptyLinesAtEnd(TABLE, 'row', 1)).ok).toBe(false)
  })
})

describe('sortByColumn', () => {
  const people = () =>
    stateFor([
      ['Name', 'Age'],
      ['carol', '30'],
      ['', '5'],
      ['Alice', '100'],
      ['bob', '9'],
    ])

  it('sorts A→Z, case-insensitively, keeping the header row and putting empty cells last', () => {
    expect(grid(run(people(), sortByColumn(TABLE, 0, 'asc')).state).map((r) => r[0])).toEqual(['Name', 'Alice', 'bob', 'carol', ''])
  })

  it('sorts Z→A, still with empty cells last', () => {
    expect(grid(run(people(), sortByColumn(TABLE, 0, 'desc')).state).map((r) => r[0])).toEqual(['Name', 'carol', 'bob', 'Alice', ''])
  })

  it('compares numbers by value', () => {
    expect(grid(run(people(), sortByColumn(TABLE, 1, 'asc')).state).map((r) => r[1])).toEqual(['Age', '5', '9', '30', '100'])
  })

  it('refuses a table with cells spanning rows', () => {
    const start = stateFor([
      ['A', 'B'],
      [{ text: 'x', rowspan: 2 }, 'y'],
      ['z'],
    ])
    expect(run(start, sortByColumn(TABLE, 1, 'asc')).ok).toBe(false)
  })
})

describe('cell content and formatting', () => {
  it('clears a column, keeping formatting unless asked', () => {
    const start = stateFor([
      ['A', 'B'],
      [{ text: 'x', attrs: { backgroundColor: '#22c55e', verticalAlign: 'middle' } }, 'y'],
    ])
    const table = tableAt(start.doc, TABLE)!
    const kept = run(start, clearCells(TABLE, lineRect(table, 'col', 0))).state
    expect(grid(kept)).toEqual([
      ['', 'B'],
      ['', 'y'],
    ])
    expect(cellNode(kept, 1, 0).attrs.backgroundColor).toBe('#22c55e')

    const reset = run(start, clearCells(TABLE, lineRect(table, 'col', 0), { resetFormat: true })).state
    expect(cellNode(reset, 1, 0).attrs).toMatchObject({ backgroundColor: null, verticalAlign: null, align: null })
  })

  it('sets attributes on every cell of a line', () => {
    const start = table3x3()
    const table = tableAt(start.doc, TABLE)!
    const state = run(start, setCellsAttrs(TABLE, lineRect(table, 'row', 1), { align: 'right', unknown: 1 })).state
    expect([0, 1, 2].map((c) => cellNode(state, 1, c).attrs.align)).toEqual(['right', 'right', 'right'])
    expect(cellNode(state, 0, 0).attrs.align).toBeNull()
    expect(cellNode(state, 1, 0).attrs).not.toHaveProperty('unknown')
  })
})
