// Where the table controls sit, derived from a measured table (see
// useTableOverlay.ts). Shared by the components that draw them and by
// EditorTableControls, which anchors the menus to them. All viewport
// coordinates; a control whose anchor has scrolled out of the table's scroll
// wrapper gives null.

import type { Rect } from '@tiptap/pm/tables'
import type { TableGeometry } from './useTableOverlay'
import type { AnchorRect } from './types'

/** Thickness of the row/column handles, in px. */
export const HANDLE = 14
/**
 * Gap between a handle and the table's edge, in px. Negative: the handle
 * overlaps the edge, so the small resting pill drawn in it sits on the table's
 * border line (see TableHandles.vue).
 */
export const HANDLE_GAP = -5
/** Cap on a handle's length along its column / row; it's centred on that line, in px. */
export const HANDLE_MAX = 30
/** Thickness of the extend bars, and their gap to the table's edge, in px. */
export const BAR = 12
export const BAR_GAP = 4
/** Size of the cell-menu button on the selection outline (when hovered), in px. */
export const CELL_BUTTON = 18

/**
 * The column handle: centred on the column's top edge, at most HANDLE_MAX long,
 * clipped to the scroll wrapper.
 */
export function columnHandleRect(table: TableGeometry, index: number): AnchorRect | null {
  const col = table.columns[index]
  if (!col) return null
  const length = Math.min(col.width, HANDLE_MAX)
  const start = col.left + (col.width - length) / 2
  const left = Math.max(start, table.clipLeft)
  const right = Math.min(start + length, table.clipRight)
  if (right - left < 8) return null
  return { left, top: table.top - HANDLE - HANDLE_GAP, width: right - left, height: HANDLE }
}

/**
 * The row handle: centred on the row's left edge, at most HANDLE_MAX long.
 * Hidden once the table's left edge has scrolled out of the wrapper (it would
 * float detached in the margin).
 */
export function rowHandleRect(table: TableGeometry, index: number): AnchorRect | null {
  const row = table.rows[index]
  if (!row || table.left < table.clipLeft - 1) return null
  const length = Math.min(row.height, HANDLE_MAX)
  return { left: table.left - HANDLE - HANDLE_GAP, top: row.top + (row.height - length) / 2, width: HANDLE, height: length }
}

export function handleRect(table: TableGeometry, axis: 'row' | 'col', index: number): AnchorRect | null {
  return axis === 'col' ? columnHandleRect(table, index) : rowHandleRect(table, index)
}

/** The box around a rectangle of cells, clipped to the scroll wrapper (null if fully hidden). */
export function cellsBox(table: TableGeometry, rect: Rect): (AnchorRect & { clippedRight: boolean }) | null {
  const first = table.columns[rect.left]
  const last = table.columns[rect.right - 1]
  const top = table.rows[rect.top]
  const bottom = table.rows[rect.bottom - 1]
  if (!first || !last || !top || !bottom) return null
  const rawRight = last.left + last.width
  const left = Math.max(first.left, table.clipLeft)
  const right = Math.min(rawRight, table.clipRight)
  if (right - left < 2) return null
  return { left, top: top.top, width: right - left, height: bottom.top + bottom.height - top.top, clippedRight: rawRight > table.clipRight + 1 }
}

/** The cell-menu button, centred on the right edge of the selected cells. */
export function cellButtonRect(table: TableGeometry, rect: Rect): AnchorRect | null {
  const box = cellsBox(table, rect)
  if (!box || box.clippedRight) return null
  return {
    left: box.left + box.width - CELL_BUTTON / 2,
    top: box.top + box.height / 2 - CELL_BUTTON / 2,
    width: CELL_BUTTON,
    height: CELL_BUTTON,
  }
}
