// -----------------------------------------------------------------------
// tableCommands
//
// The operations behind the table controls (row/column handles, their menus,
// the cell menu and the extend bars), as plain ProseMirror commands:
// `(state, dispatch?) => boolean`. Called without `dispatch` they only answer
// whether they apply, which the menus use to disable items.
//
// Every command names its table by `tablePos`, the position just before the
// table node, and its row/column by index. They don't depend on where the
// selection is, so a menu keeps working even after the selection moved.
//
// Built on prosemirror-tables' TableMap: a grid of `width × height` slots, each
// holding the (table-relative) position of the cell covering it. A merged cell
// covers several slots.
// -----------------------------------------------------------------------

import { Fragment, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import type { Command, EditorState, Transaction } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import {
  CellSelection,
  TableMap,
  addColumn,
  addRow,
  moveTableColumn,
  moveTableRow,
  removeColumn,
  removeRow,
  type Rect,
  type TableRect,
} from '@tiptap/pm/tables'
import { CELL_FORMAT_ATTRS } from './Table'

/** A row ('row') or a column ('col'). */
export type Axis = 'row' | 'col'

export interface TableInfo {
  node: PMNode
  /** Position just before the table node. */
  pos: number
  /** First position inside the table (where TableMap positions count from). */
  start: number
  map: TableMap
}

interface CellAt {
  /** Absolute position just before the cell node. */
  pos: number
  node: PMNode
}

// -----------------------------------------------------------------------
// Locating tables, lines and cells
// -----------------------------------------------------------------------

/** The table whose node starts at `tablePos`, or null if there is none. */
export function tableAt(doc: PMNode, tablePos: number): TableInfo | null {
  const node = doc.nodeAt(tablePos)
  if (!node || node.type.spec.tableRole !== 'table') return null
  return { node, pos: tablePos, start: tablePos + 1, map: TableMap.get(node) }
}

/** The innermost table containing `$pos`, or null. */
export function tableAround($pos: ResolvedPos): TableInfo | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth)
    if (node.type.spec.tableRole === 'table') {
      const pos = $pos.before(depth)
      return { node, pos, start: pos + 1, map: TableMap.get(node) }
    }
  }
  return null
}

/** How many rows / columns the table has. */
export function lineCount(table: TableInfo, axis: Axis): number {
  return axis === 'row' ? table.map.height : table.map.width
}

/** The grid rectangle covering one whole row / column. */
export function lineRect(table: TableInfo, axis: Axis, index: number): Rect {
  const { width, height } = table.map
  return axis === 'row'
    ? { left: 0, right: width, top: index, bottom: index + 1 }
    : { left: index, right: index + 1, top: 0, bottom: height }
}

/**
 * Run one of prosemirror-tables' add/remove helpers on a fresh transform of
 * `tr`'s current document and append its steps to `tr`. The helpers map their
 * positions through the *whole* `tr.mapping`, so calling them twice on one
 * transaction (with a table re-read from `tr.doc` in between) would shift the
 * second call's positions by the first call's steps.
 */
function appendSteps(tr: Transaction, apply: (sub: Transaction) => void) {
  const sub = new Transform(tr.doc)
  apply(sub as unknown as Transaction)
  for (const step of sub.steps) tr.step(step)
}

function wholeTableRect(table: TableInfo): TableRect {
  return { left: 0, top: 0, right: table.map.width, bottom: table.map.height, map: table.map, tableStart: table.start, table: table.node }
}

/**
 * The distinct cells covering any slot of `rect`, in document order. Unlike
 * TableMap.cellsInRect this includes a merged cell that starts outside the
 * rectangle and reaches into it.
 */
export function cellsInRect(table: TableInfo, rect: Rect): CellAt[] {
  const { map } = table
  const seen = new Set<number>()
  for (let row = rect.top; row < rect.bottom; row++) {
    for (let col = rect.left; col < rect.right; col++) seen.add(map.map[row * map.width + col])
  }
  return [...seen].sort((a, b) => a - b).map((rel) => ({ pos: table.start + rel, node: table.node.nodeAt(rel)! }))
}

/** The cell covering grid slot (row, col). */
function cellAtSlot(table: TableInfo, row: number, col: number): CellAt {
  const rel = table.map.map[row * table.map.width + col]
  return { pos: table.start + rel, node: table.node.nodeAt(rel)! }
}

/** A position inside the table's first cell, to point moveTableRow/Column at the table. */
function positionInside(table: TableInfo): number {
  return table.start + table.map.map[0] + 1
}

const isIndex = (table: TableInfo, axis: Axis, index: number) =>
  Number.isInteger(index) && index >= 0 && index < lineCount(table, axis)

/** Whether every cell in the row / column is a header cell (as toggleHeaderRow/Column test it). */
export function isHeaderLine(table: TableInfo, axis: Axis, index = 0): boolean {
  if (!isIndex(table, axis, index)) return false
  return cellsInRect(table, lineRect(table, axis, index)).every((c) => c.node.type.spec.tableRole === 'header_cell')
}

/**
 * Whether a merged cell crosses the edge of the row / column: a cell spanning
 * several rows (for a row) or several columns (for a column). Such a line can't
 * be copied or removed on its own.
 */
export function lineHasCrossingCells(table: TableInfo, axis: Axis, index: number): boolean {
  const { map } = table
  for (const { pos } of cellsInRect(table, lineRect(table, axis, index))) {
    const rect = map.findCell(pos - table.start)
    if (axis === 'row' ? rect.top !== index || rect.bottom !== index + 1 : rect.left !== index || rect.right !== index + 1) {
      return true
    }
  }
  return false
}

/** Whether a cell holds nothing but one empty paragraph (or other empty textblock). */
export function isCellEmpty(cell: PMNode): boolean {
  return cell.childCount === 1 && cell.firstChild!.isTextblock && cell.firstChild!.content.size === 0
}

/** Whether every cell in the row / column is empty. */
export function isLineEmpty(table: TableInfo, axis: Axis, index: number): boolean {
  return cellsInRect(table, lineRect(table, axis, index)).every((c) => isCellEmpty(c.node))
}

// -----------------------------------------------------------------------
// Selection
// -----------------------------------------------------------------------

/** Select a whole row / column (a CellSelection), as clicking its handle does. */
export function selectLine(tablePos: number, axis: Axis, index: number): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !isIndex(table, axis, index)) return false
    if (dispatch) {
      const $cell = state.doc.resolve(axis === 'row' ? cellAtSlot(table, index, 0).pos : cellAtSlot(table, 0, index).pos)
      const selection = axis === 'row' ? CellSelection.rowSelection($cell) : CellSelection.colSelection($cell)
      dispatch(state.tr.setSelection(selection))
    }
    return true
  }
}

// -----------------------------------------------------------------------
// Insert / move / duplicate / delete
// -----------------------------------------------------------------------

/** Insert an empty row / column before or after line `index`. */
export function insertLine(tablePos: number, axis: Axis, index: number, side: 'before' | 'after'): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !isIndex(table, axis, index)) return false
    if (dispatch) {
      const at = side === 'before' ? index : index + 1
      const tr = state.tr
      if (axis === 'row') addRow(tr, wholeTableRect(table), at)
      else addColumn(tr, wholeTableRect(table), at)
      dispatch(tr)
    }
    return true
  }
}

/**
 * Move line `from` to index `to` (array-move: the others shift to make room)
 * and select it. Fails when merged cells are in the way.
 */
export function moveLine(tablePos: number, axis: Axis, from: number, to: number): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !isIndex(table, axis, from) || !isIndex(table, axis, to) || from === to) return false
    const options = { from, to, pos: positionInside(table), select: true }
    return axis === 'row' ? moveTableRow(options)(state, dispatch) : moveTableColumn(options)(state, dispatch)
  }
}

/**
 * Insert a copy of line `index` right after it, keeping its content and cell
 * formatting. Copying the header row (or column) gives a normal row (column):
 * only the original stays a header. Fails when a merged cell crosses the line.
 */
export function duplicateLine(tablePos: number, axis: Axis, index: number): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !isIndex(table, axis, index) || lineHasCrossingCells(table, axis, index)) return false
    if (!dispatch) return true

    const schema = state.schema
    const cellType = Object.values(schema.nodes).find((type) => type.spec.tableRole === 'cell')!
    // The copy of a header line drops to normal cells, except where the other
    // axis's header line crosses it (the header column's cell in a copied header row).
    const demote = isHeaderLine(table, axis, index)
    const crossHeader = isHeaderLine(table, axis === 'row' ? 'col' : 'row', 0)
    const copyOf = (cell: PMNode, crossIndex: number) => {
      const type = demote && !(crossHeader && crossIndex === 0) ? cellType : cell.type
      return type.create(cell.attrs, cell.content, cell.marks)
    }

    const tr = state.tr
    if (axis === 'row') {
      // No cell spans rows here, so the row is the table's child `index`.
      const rowNode = table.node.child(index)
      let rowEnd = table.start
      for (let i = 0; i <= index; i++) rowEnd += table.node.child(i).nodeSize
      const cells: PMNode[] = []
      let col = 0
      rowNode.forEach((cell) => {
        cells.push(copyOf(cell, col))
        col += cell.attrs.colspan ?? 1
      })
      tr.insert(rowEnd, rowNode.type.create(rowNode.attrs, cells, rowNode.marks))
    } else {
      // No cell spans columns here: insert each cell's copy right after it, in
      // the same row (a cell spanning rows gets one copy, spanning the same rows).
      for (const { pos, node } of cellsInRect(table, lineRect(table, 'col', index))) {
        const row = table.map.findCell(pos - table.start).top
        tr.insert(tr.mapping.map(pos + node.nodeSize), copyOf(node, row))
      }
    }
    dispatch(tr)
    return true
  }
}

/** Delete line `index`. Deleting the table's only row / column deletes the table. */
export function deleteLine(tablePos: number, axis: Axis, index: number): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !isIndex(table, axis, index)) return false
    if (dispatch) {
      const tr = state.tr
      if (lineCount(table, axis) === 1) tr.delete(table.pos, table.pos + table.node.nodeSize)
      else if (axis === 'row') removeRow(tr, wholeTableRect(table), index)
      else removeColumn(tr, wholeTableRect(table), index)
      dispatch(tr)
    }
    return true
  }
}

// -----------------------------------------------------------------------
// Adding / removing lines at the end (the extend bars)
// -----------------------------------------------------------------------

/** Append `count` empty rows / columns. */
export function addLinesAtEnd(tablePos: number, axis: Axis, count = 1): Command {
  return (state, dispatch) => {
    if (!tableAt(state.doc, tablePos) || !Number.isInteger(count) || count < 1) return false
    if (dispatch) {
      const tr = state.tr
      for (let i = 0; i < count; i++) {
        // The table changes with every line, so look it up again each time.
        const table = tableAt(tr.doc, tablePos)!
        if (axis === 'row') appendSteps(tr, (sub) => addRow(sub, wholeTableRect(table), table.map.height))
        else appendSteps(tr, (sub) => addColumn(sub, wholeTableRect(table), table.map.width))
      }
      dispatch(tr)
    }
    return true
  }
}

/**
 * How many trailing rows / columns could be removed by dragging an extend bar
 * back: the run of empty lines at the end, never the table's last line, and
 * stopping at a line a merged cell crosses.
 */
export function removableLinesAtEnd(table: TableInfo, axis: Axis): number {
  let n = 0
  for (let i = lineCount(table, axis) - 1; i > 0; i--) {
    if (!isLineEmpty(table, axis, i) || lineHasCrossingCells(table, axis, i)) break
    n++
  }
  return n
}

/** Remove up to `count` empty rows / columns from the end (see removableLinesAtEnd). */
export function removeEmptyLinesAtEnd(tablePos: number, axis: Axis, count = 1): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !Number.isInteger(count) || count < 1) return false
    const n = Math.min(count, removableLinesAtEnd(table, axis))
    if (n === 0) return false
    if (dispatch) {
      const tr = state.tr
      for (let i = 0; i < n; i++) {
        const current = tableAt(tr.doc, tablePos)!
        const last = lineCount(current, axis) - 1
        if (axis === 'row') appendSteps(tr, (sub) => removeRow(sub, wholeTableRect(current), last))
        else appendSteps(tr, (sub) => removeColumn(sub, wholeTableRect(current), last))
      }
      dispatch(tr)
    }
    return true
  }
}

// -----------------------------------------------------------------------
// Sorting
// -----------------------------------------------------------------------

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Sort the table's rows by the text in column `col`, A→Z ('asc') or Z→A
 * ('desc'). Header rows stay where they are; empty cells always sort last; rows
 * with equal text keep their order. Fails when a merged cell spans rows (whole
 * rows can't be moved then).
 */
export function sortByColumn(tablePos: number, col: number, direction: 'asc' | 'desc'): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table || !isIndex(table, 'col', col)) return false
    const { height } = table.map
    for (let row = 0; row < height; row++) {
      if (lineHasCrossingCells(table, 'row', row)) return false
    }
    if (!dispatch) return true

    const sign = direction === 'asc' ? 1 : -1
    const key = (row: number) => cellAtSlot(table, row, col).node.textContent.trim()
    const body: number[] = []
    for (let row = 0; row < height; row++) if (!isHeaderLine(table, 'row', row)) body.push(row)
    const sorted = [...body].sort((a, b) => {
      const ka = key(a)
      const kb = key(b)
      if (!ka || !kb) return (ka ? 0 : 1) - (kb ? 0 : 1)
      return sign * collator.compare(ka, kb)
    })
    if (sorted.every((row, i) => row === body[i])) return true

    // Rebuild the table's rows: header rows in place, the others in sorted order.
    const rows: PMNode[] = []
    let next = 0
    for (let row = 0; row < height; row++) {
      rows.push(table.node.child(body.includes(row) ? sorted[next++] : row))
    }
    const tr = state.tr.replaceWith(table.start, table.start + table.node.content.size, Fragment.from(rows))
    dispatch(tr)
    return true
  }
}

// -----------------------------------------------------------------------
// Cell content and formatting
// -----------------------------------------------------------------------

/**
 * Empty the cells covering `rect`. With `resetFormat`, also drop their
 * alignment and background color.
 */
export function clearCells(tablePos: number, rect: Rect, options: { resetFormat?: boolean } = {}): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table) return false
    if (dispatch) {
      const tr = state.tr
      // Back to front, so the positions still to visit don't shift.
      for (const { pos, node } of cellsInRect(table, rect).reverse()) {
        if (options.resetFormat) tr.setNodeMarkup(pos, undefined, withAttrs(node, resetFormatAttrs()))
        if (!isCellEmpty(node)) {
          tr.replaceWith(pos + 1, pos + node.nodeSize - 1, node.type.createAndFill()!.content)
        }
      }
      dispatch(tr)
    }
    return true
  }
}

/**
 * Set attributes (e.g. `{ backgroundColor }`, `{ align }`, `{ verticalAlign }`)
 * on every cell covering `rect`. `null` clears one. Keys a cell doesn't have
 * are ignored.
 */
export function setCellsAttrs(tablePos: number, rect: Rect, attrs: Record<string, unknown>): Command {
  return (state, dispatch) => {
    const table = tableAt(state.doc, tablePos)
    if (!table) return false
    if (dispatch) {
      const tr = state.tr
      for (const { pos, node } of cellsInRect(table, rect)) tr.setNodeMarkup(pos, undefined, withAttrs(node, attrs))
      dispatch(tr)
    }
    return true
  }
}

function resetFormatAttrs(): Record<string, null> {
  return Object.fromEntries(CELL_FORMAT_ATTRS.map((name) => [name, null]))
}

// The cell's attrs with `changes` applied, for the keys the cell type knows.
function withAttrs(cell: PMNode, changes: Record<string, unknown>) {
  const next: Record<string, unknown> = { ...cell.attrs }
  for (const [name, value] of Object.entries(changes)) if (name in next) next[name] = value
  return next
}

/** The cell selection's rectangle in its table, or null when the selection isn't one. */
export function cellSelectionRect(state: EditorState): { table: TableInfo; rect: Rect } | null {
  const selection = state.selection
  if (!(selection instanceof CellSelection)) return null
  const table = tableAround(selection.$anchorCell)
  if (!table) return null
  const rect = table.map.rectBetween(selection.$anchorCell.pos - table.start, selection.$headCell.pos - table.start)
  return { table, rect }
}
