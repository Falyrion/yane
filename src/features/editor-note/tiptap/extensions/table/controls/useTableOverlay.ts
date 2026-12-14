// -----------------------------------------------------------------------
// useTableOverlay
//
// Measures tables in the editor so the table controls can be painted on top
// of them (see EditorTableControls.vue for why it's an overlay and not a
// NodeView). Everything is in viewport coordinates, for `position: fixed`.
//
// Two tables matter, often the same one:
// - the hovered table: the one under the pointer. Its row/column handles and
//   extend bars follow the hovered cell.
// - the selection's table: the one holding the cell selection or the caret.
//   Its selection outline and cell-menu button follow the selected cells.
//
// Positions go stale whenever the document, the selection, the scroll position
// or the layout changes, so every one of those schedules a re-measure (batched
// into one animation frame).
// -----------------------------------------------------------------------

import { reactive, watch, onBeforeUnmount } from 'vue'
import type { Editor } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'
import type { Transaction } from '@tiptap/pm/state'
import { CellSelection, cellAround, type Rect } from '@tiptap/pm/tables'
import { tableAt, tableAround } from '../tableCommands'

export interface ColumnBox {
  left: number
  width: number
}

export interface RowBox {
  top: number
  height: number
}

export interface TableGeometry {
  /** Position just before the table node. */
  pos: number
  left: number
  top: number
  width: number
  height: number
  /**
   * The visible horizontal range of the table's scroll wrapper. A wide table
   * scrolls inside it, so its own left/right edges can lie outside this range.
   */
  clipLeft: number
  clipRight: number
  /** The wrapper's bottom edge: below the table, plus the horizontal scrollbar when it shows. */
  clipBottom: number
  columns: ColumnBox[]
  rows: RowBox[]
}

export interface TableOverlayState {
  /** The table under the pointer, and the row/column of the hovered cell (−1 = none). */
  hover: { table: TableGeometry | null; row: number; col: number }
  /** The table holding the selection, and the selected cells' grid rectangle. */
  selection: { table: TableGeometry | null; rect: Rect | null; isCellSelection: boolean }
  /**
   * While true, hover changes are ignored: a menu is open or a drag is under way,
   * and the controls it belongs to must stay put.
   */
  locked: boolean
}

// How far outside a hovered table the pointer may stray (towards its handles and
// extend bars) before the hover lets go, in px.
const HOVER_MARGIN = 40

// -----------------------------------------------------------------------
// Measuring
// -----------------------------------------------------------------------

function tableElements(view: EditorView, pos: number) {
  const dom = view.nodeDOM(pos) as HTMLElement | null
  if (!dom) return null
  // With resizing on, TableKit's node view renders a .tableWrapper holding the
  // <table>; the wrapper is the horizontal scroll container.
  const table = dom.nodeName === 'TABLE' ? (dom as HTMLTableElement) : dom.querySelector('table')
  if (!table) return null
  return { wrapper: dom, table }
}

/** Measure the table whose node starts at `pos`, or null if it isn't rendered. */
export function measureTable(view: EditorView, pos: number): TableGeometry | null {
  const info = tableAt(view.state.doc, pos)
  const els = info && tableElements(view, pos)
  if (!info || !els) return null

  const rect = els.table.getBoundingClientRect()
  const clip = els.wrapper.getBoundingClientRect()

  const rows: RowBox[] = []
  for (const tr of Array.from(els.table.rows)) {
    const r = tr.getBoundingClientRect()
    rows.push({ top: r.top, height: r.height })
  }

  // Each column from a cell that covers exactly that column (no colspan). When
  // every row merges across a column, split the merged cell evenly instead.
  const { map } = info
  const columns: ColumnBox[] = []
  for (let col = 0; col < map.width; col++) {
    let box: ColumnBox | null = null
    for (let row = 0; row < map.height && !box; row++) {
      const rel = map.map[row * map.width + col]
      const cellRect = map.findCell(rel)
      if (cellRect.left !== col || cellRect.right !== col + 1) continue
      const el = view.nodeDOM(info.start + rel) as HTMLElement | null
      if (el?.getBoundingClientRect) {
        const r = el.getBoundingClientRect()
        box = { left: r.left, width: r.width }
      }
    }
    if (!box) {
      const rel = map.map[col]
      const cellRect = map.findCell(rel)
      const el = view.nodeDOM(info.start + rel) as HTMLElement | null
      const r = el?.getBoundingClientRect?.()
      const span = cellRect.right - cellRect.left
      box = r ? { left: r.left + ((col - cellRect.left) * r.width) / span, width: r.width / span } : { left: rect.left, width: 0 }
    }
    columns.push(box)
  }

  return {
    pos,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    clipLeft: clip.left,
    clipRight: clip.right,
    clipBottom: clip.bottom,
    columns,
    rows,
  }
}

/** Index of the column / row containing the coordinate, or −1. */
export function columnAt(table: TableGeometry, x: number): number {
  return table.columns.findIndex((c) => x >= c.left && x < c.left + c.width)
}

export function rowAt(table: TableGeometry, y: number): number {
  return table.rows.findIndex((r) => y >= r.top && y < r.top + r.height)
}

/** Like columnAt / rowAt, but clamped to the table: a point beyond an edge gives the edge line. */
export function nearestColumn(table: TableGeometry, x: number): number {
  const i = columnAt(table, x)
  if (i >= 0) return i
  return x < table.left ? 0 : table.columns.length - 1
}

export function nearestRow(table: TableGeometry, y: number): number {
  const i = rowAt(table, y)
  if (i >= 0) return i
  return y < table.top ? 0 : table.rows.length - 1
}

// -----------------------------------------------------------------------
// The composable
// -----------------------------------------------------------------------

export function useTableOverlay(getEditor: () => Editor | null | undefined) {
  const state = reactive<TableOverlayState>({
    hover: { table: null, row: -1, col: -1 },
    selection: { table: null, rect: null, isCellSelection: false },
    locked: false,
  })

  // The hovered table's position, kept apart from its geometry so it can be
  // mapped through edits before the next measure.
  let hoverPos = -1
  const pointer = { x: 0, y: 0, seen: false }

  function editable(): Editor | null {
    const editor = getEditor()
    return editor && !editor.isDestroyed && editor.isEditable ? editor : null
  }

  function clearHover() {
    hoverPos = -1
    state.hover.table = null
    state.hover.row = -1
    state.hover.col = -1
  }

  // The table (position) a DOM element sits in, if it's one of this editor's.
  function tablePosFromElement(editor: Editor, el: Element | null): number {
    const wrapper = el?.closest('.tableWrapper, table')
    if (!wrapper || !editor.view.dom.contains(wrapper)) return -1
    const tableEl = wrapper.nodeName === 'TABLE' ? wrapper : wrapper.querySelector('table')
    if (!tableEl) return -1
    try {
      const table = tableAround(editor.state.doc.resolve(editor.view.posAtDOM(tableEl, 0)))
      return table ? table.pos : -1
    } catch {
      return -1
    }
  }

  function near(table: TableGeometry, x: number, y: number) {
    return (
      x >= table.left - HOVER_MARGIN &&
      x <= table.left + table.width + HOVER_MARGIN &&
      y >= table.top - HOVER_MARGIN &&
      y <= table.top + table.height + HOVER_MARGIN
    )
  }

  function updateHover() {
    const editor = editable()
    if (!editor) {
      clearHover()
      return
    }
    if (state.locked || !pointer.seen) return

    const target = document.elementFromPoint(pointer.x, pointer.y)
    // Over our own controls (a handle, a bar, a menu): keep everything as it is,
    // so they stay reachable across the gap around the table.
    if (target?.closest('.table-controls')) return

    const pos = tablePosFromElement(editor, target)
    if (pos >= 0) {
      if (pos !== hoverPos || !state.hover.table) {
        hoverPos = pos
        state.hover.table = measureTable(editor.view, pos)
      }
      const table = state.hover.table
      if (!table) return
      const col = columnAt(table, pointer.x)
      const row = rowAt(table, pointer.y)
      // In the wrapper's padding but off the cells: keep the last cell.
      if (col >= 0 && row >= 0) {
        state.hover.col = col
        state.hover.row = row
      }
      return
    }

    if (state.hover.table && near(state.hover.table, pointer.x, pointer.y)) return
    clearHover()
  }

  function measureSelection(editor: Editor) {
    const { selection } = editor.state
    let tablePos = -1
    let rect: Rect | null = null
    const isCellSelection = selection instanceof CellSelection

    if (isCellSelection) {
      const table = tableAround(selection.$anchorCell)
      if (table) {
        tablePos = table.pos
        rect = table.map.rectBetween(selection.$anchorCell.pos - table.start, selection.$headCell.pos - table.start)
      }
    } else if (editor.view.hasFocus()) {
      // A caret (or text selection) inside one cell outlines that cell.
      const $cell = cellAround(selection.$head)
      const $other = cellAround(selection.$anchor)
      const table = $cell && tableAround($cell)
      if (table && $other && $other.pos === $cell.pos) {
        tablePos = table.pos
        rect = table.map.findCell($cell.pos - table.start)
      }
    }

    if (tablePos < 0) {
      state.selection.table = null
      state.selection.rect = null
      state.selection.isCellSelection = false
      return
    }
    state.selection.table =
      state.hover.table?.pos === tablePos ? state.hover.table : measureTable(editor.view, tablePos)
    state.selection.rect = state.selection.table ? rect : null
    state.selection.isCellSelection = isCellSelection
  }

  // Re-measure both tables from scratch.
  function measure() {
    const editor = editable()
    if (!editor) {
      clearHover()
      state.selection.table = null
      state.selection.rect = null
      return
    }
    if (hoverPos >= 0) {
      const table = measureTable(editor.view, hoverPos)
      if (!table) clearHover()
      else {
        state.hover.table = table
        if (state.hover.col >= table.columns.length) state.hover.col = table.columns.length - 1
        if (state.hover.row >= table.rows.length) state.hover.row = table.rows.length - 1
      }
    }
    measureSelection(editor)
    syncScrollableWrappers(editor)
    updateHover()
  }

  // Flag every table wrapper that overflows horizontally (shows a scrollbar)
  // with `is-scrollable`; the stylesheet keys a small gap above the scrollbar
  // off it, so the gap only exists when the scrollbar does.
  function syncScrollableWrappers(editor: Editor) {
    for (const wrapper of Array.from(editor.view.dom.querySelectorAll<HTMLElement>('.tableWrapper'))) {
      wrapper.classList.toggle('is-scrollable', wrapper.scrollWidth > wrapper.clientWidth + 1)
    }
  }

  let frame = 0
  function scheduleRefresh() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      measure()
    })
  }

  function onTransaction({ transaction }: { transaction: Transaction }) {
    // Keep the hovered table's position valid across edits above it.
    if (hoverPos >= 0 && transaction.docChanged) {
      const mapped = transaction.mapping.mapResult(hoverPos, 1)
      hoverPos = mapped.deleted ? -1 : mapped.pos
      if (hoverPos < 0) clearHover()
    }
    scheduleRefresh()
  }

  function onPointerMove(event: PointerEvent) {
    pointer.x = event.clientX
    pointer.y = event.clientY
    pointer.seen = true
    updateHover()
  }

  // -----------------------------------------------------------------------
  // Wiring
  // -----------------------------------------------------------------------

  let bound: Editor | null = null
  let resizeObserver: ResizeObserver | null = null

  function bind(editor: Editor | null | undefined) {
    unbind()
    if (!editor) return
    editor.on('transaction', onTransaction)
    editor.on('focus', scheduleRefresh)
    editor.on('blur', scheduleRefresh)
    // Capture, so scrolling inside any container is caught, not just the window.
    window.addEventListener('scroll', scheduleRefresh, true)
    window.addEventListener('resize', scheduleRefresh)
    window.addEventListener('pointermove', onPointerMove)
    // A tap moves no pointer.
    window.addEventListener('pointerdown', onPointerMove)
    // Layout changes that come with no transaction (container resize, fonts
    // loading, text wrapping) show up as the editable element's own box changing.
    resizeObserver = new ResizeObserver(scheduleRefresh)
    resizeObserver.observe(editor.view.dom)
    bound = editor
    scheduleRefresh()
  }

  function unbind() {
    if (bound) {
      bound.off('transaction', onTransaction)
      bound.off('focus', scheduleRefresh)
      bound.off('blur', scheduleRefresh)
    }
    window.removeEventListener('scroll', scheduleRefresh, true)
    window.removeEventListener('resize', scheduleRefresh)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerdown', onPointerMove)
    resizeObserver?.disconnect()
    resizeObserver = null
    bound = null
  }

  watch(getEditor, bind, { immediate: true })

  onBeforeUnmount(() => {
    if (frame) cancelAnimationFrame(frame)
    unbind()
  })

  /** Freeze (or release) the hover, e.g. while a menu is open. Releasing re-reads the pointer. */
  function setLocked(locked: boolean) {
    state.locked = locked
    if (!locked) updateHover()
  }

  return { state, scheduleRefresh, setLocked, pointer }
}
