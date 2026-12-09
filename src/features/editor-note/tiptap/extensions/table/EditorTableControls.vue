<script setup>
// -----------------------------------------------------------------------
// EditorTableControls
//
// Chrome around the active table, revealed per hovered cell:
//   - the column handle above that cell's column and the row handle left of
//     its row
//   - the "add column" button (right edge) only while hovering a cell in the
//     last column; the "add row" button (bottom edge) only in the last row
//
// The handles are dual-purpose:
//   - click        → select that whole column / row
//   - click + drag → reorder it (a drop indicator shows where it will land)
//
// Why an overlay instead of a NodeView: TableKit already installs its own
// NodeView (TableView) to render the <colgroup> that drives column resizing.
// Replacing it would mean re-implementing that. So instead this is a separate
// layer that *measures* the rendered table and paints controls on top of it.
//
// Positioning is viewport-based (position: fixed + getBoundingClientRect), so
// it has to be recomputed whenever the document, selection, or scroll/size
// changes. See scheduleRefresh and the listeners in bind().
//
// The controls belong to the table that contains the current selection; which
// of them show is driven by where the pointer is (see the Hover section).
// -----------------------------------------------------------------------

import { h, ref, reactive, watch, onBeforeUnmount } from 'vue'
import {
  TableMap,
  CellSelection,
  moveTableColumn,
  moveTableRow,
  deleteCellSelection,
} from '@tiptap/pm/tables'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps({
  editor: {
    type: Object,
    default: null,
  },
})

// The six-dot "grip" icon shown inside each handle. `currentColor` lets it
// inherit the handle's colour (so it brightens on hover / turns white while
// dragging). It's drawn upright for row handles and rotated 90° via CSS for
// column handles.
const DRAG_DOTS_PATH =
  'M360-160q-33 0-56.5-23.5T280-240q0-33 23.5-56.5T360-320q33 0 56.5 23.5T440-240q0 33-23.5 56.5T360-160Zm240 0q-33 0-56.5-23.5T520-240q0-33 23.5-56.5T600-320q33 0 56.5 23.5T680-240q0 33-23.5 56.5T600-160ZM360-400q-33 0-56.5-23.5T280-480q0-33 23.5-56.5T360-560q33 0 56.5 23.5T440-480q0 33-23.5 56.5T360-400Zm240 0q-33 0-56.5-23.5T520-480q0-33 23.5-56.5T600-560q33 0 56.5 23.5T680-480q0 33-23.5 56.5T600-400ZM360-640q-33 0-56.5-23.5T280-720q0-33 23.5-56.5T360-800q33 0 56.5 23.5T440-720q0 33-23.5 56.5T360-640Zm240 0q-33 0-56.5-23.5T520-720q0-33 23.5-56.5T600-800q33 0 56.5 23.5T680-720q0 33-23.5 56.5T600-640Z'
const DragDots = () =>
  h(
    'svg',
    {
      class: 'table-controls__dots',
      viewBox: '0 -960 960 960',
      xmlns: 'http://www.w3.org/2000/svg',
      fill: 'currentColor',
      'aria-hidden': 'true',
    },
    [h('path', { d: DRAG_DOTS_PATH })],
  )

// Icons for the delete menu's buttons (both inherit `currentColor`).
const DELETE_ICON_PATH =
  'M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z'
const CLEAR_ICON_PATH =
  'm336-280 144-144 144 144 56-56-144-144 144-144-56-56-144 144-144-144-56 56 144 144-144 144 56 56ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z'
const menuIcon = (path) => () =>
  h(
    'svg',
    {
      class: 'table-controls__menu-icon',
      viewBox: '0 -960 960 960',
      xmlns: 'http://www.w3.org/2000/svg',
      fill: 'currentColor',
      'aria-hidden': 'true',
    },
    [h('path', { d: path })],
  )
const DeleteIcon = menuIcon(DELETE_ICON_PATH)
const ClearIcon = menuIcon(CLEAR_ICON_PATH)

// Icon for the header toggle: a table outline with its top band (header row) or
// left band (header column) filled in. Own 24×24 viewBox, unlike the icons above.
const HEADER_FRAME_PATH =
  'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v14h14V5H5Z'
const HEADER_ROW_BAND_PATH = 'M4 4h16v5H4z'
const HEADER_COL_BAND_PATH = 'M4 4h5v16H4z'
const HeaderIcon = (props) =>
  h(
    'svg',
    {
      class: 'table-controls__menu-icon',
      viewBox: '0 0 24 24',
      xmlns: 'http://www.w3.org/2000/svg',
      fill: 'currentColor',
      'aria-hidden': 'true',
    },
    [
      h('path', { d: HEADER_FRAME_PATH, 'fill-rule': 'evenodd' }),
      h('path', { d: props.axis === 'col' ? HEADER_COL_BAND_PATH : HEADER_ROW_BAND_PATH }),
    ],
  )
HeaderIcon.props = ['axis']

// Thickness of the handle bars and the gap between the table and the "+"
// buttons, in px. Kept in JS because the handles are positioned inline.
const HANDLE = 14
const GAP = 6
// Offset of the handle bars from the table's edge, in px. It is separate from GAP so
// the handles can sit right on the table's frame line without moving the
// add-row/-column buttons (which stay spaced by GAP). Negative overlaps the
// border inward, 0 is flush against it, positive floats it outside the table.
const HANDLE_GAP = -5
// Cap on a handle's length along its column/row (its width for a column handle,
// its height for a row handle). A handle no longer spans the whole column/row.
// It's clamped to this and centred over the column's top / the row's left edge.
const HANDLE_MAX = 30
// How far the pointer must move before a press turns from a click into a drag.
const DRAG_THRESHOLD = 4

const visible = ref(false)
// Table bounding box and per-column / per-row rects, all in viewport
// coordinates (for position: fixed).
const box = reactive({ left: 0, top: 0, width: 0, height: 0 })
const columns = ref([]) // [{ left, width }]
const rows = ref([]) // [{ top, height }]

// The table wrapper's visible horizontal range (viewport coords). A wide table
// scrolls horizontally inside this wrapper, so the table's own left/right can
// sit outside it. Used to hide handles whose anchor has scrolled out of view.
// Otherwise a row handle (anchored to the table's left edge) floats out in the
// left margin once the table is scrolled right. See rowFrameVisible().
const clip = reactive({ left: 0, right: 0 })

// Which column/row the pointer is currently over (−1 = none). Controls are
// shown per hovered cell rather than for the whole table.
const hover = reactive({ row: -1, col: -1 })

// The menu shown for a selected row/column. `type` is 'col' | 'row' | null;
// `index` is the selected row/column. `header` says whether the first row
// (type 'row') / first column (type 'col') is currently made of header cells,
// drives the header toggle, which only shows for index 0. `menuHint` remembers
// which handle set the selection, to disambiguate a selection that reads as
// both (a 1×N or N×1 table).
const menu = reactive({ type: null, index: -1, header: false })
let menuHint = null

// Last seen pointer position, so hover can be recomputed after a re-measure
// (e.g. right after clicking into a cell, before any mouse move happens).
const pointer = { x: 0, y: 0, seen: false }

// Live drag state. `axis` is 'col' | 'row'; `from`/`to` are indices; `active`
// flips true once the pointer passes DRAG_THRESHOLD (before that it's still a
// potential click).
// `x`/`y` follow the live cursor while dragging, so the dragged handle can
// track it.
const drag = reactive({ active: false, axis: null, from: -1, to: -1, startX: 0, startY: 0, x: 0, y: 0 })
// A position inside the table, captured at drag start, so the move command can
// locate the table regardless of where the selection is.
let dragPos = -1

// -----------------------------------------------------------------------
// Locating the active table
// -----------------------------------------------------------------------

// The table (if any) that contains the selection head, with the data needed to
// build column/row selections. Recomputed from live state on every use so it
// never goes stale.
function resolveActiveTable(editor) {
  const { selection } = editor.state
  const $pos = selection.$head
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth)
    if (node.type.name === 'table') {
      return {
        node,
        start: $pos.start(depth), // first position inside the table
        before: $pos.before(depth), // position just before the table node
        map: TableMap.get(node),
      }
    }
  }
  return null
}

// A position inside the table's first cell, used as the `pos` anchor for the
// move commands.
function tableAnchorPos(table) {
  return table.start + table.map.positionAt(0, 0, table.node) + 1
}

// -----------------------------------------------------------------------
// Measuring: Read the rendered table's geometry into the reactive state
// -----------------------------------------------------------------------

function hideControls() {
  visible.value = false
  hover.row = -1
  hover.col = -1
  menu.type = null
  menu.index = -1
}

function measure() {
  const editor = props.editor
  if (!editor || editor.isDestroyed || !editor.isEditable) {
    hideControls()
    return
  }

  const table = resolveActiveTable(editor)
  if (!table) {
    hideControls()
    return
  }

  // The DOM node ProseMirror rendered for the table node. TableView's node DOM
  // is the .tableWrapper, so dig out the <table> inside it. The wrapper is the
  // horizontal scroll container, so its box is the visible clip region.
  let el = editor.view.nodeDOM(table.before)
  const wrapperEl = el && el.nodeName !== 'TABLE' ? el : null
  if (el && el.nodeName !== 'TABLE') el = el.querySelector?.('table')
  if (!el) {
    hideControls()
    return
  }

  const tableRect = el.getBoundingClientRect()
  box.left = tableRect.left
  box.top = tableRect.top
  box.width = tableRect.width
  box.height = tableRect.height

  // Visible horizontal range: the wrapper clips a wide, scrolled table. Fall
  // back to the table's own box when there's no wrapper (no clipping then).
  const clipRect = (wrapperEl || el).getBoundingClientRect()
  clip.left = clipRect.left
  clip.right = clipRect.right

  // Columns from the first row's cells (one entry per column). Colspans in the
  // first row would skew this; the default tables we create don't have them.
  const firstRow = el.rows[0]
  const cols = []
  if (firstRow) {
    for (const cell of firstRow.cells) {
      const r = cell.getBoundingClientRect()
      cols.push({ left: r.left, width: r.width })
    }
  }
  columns.value = cols

  // Rows from each <tr>.
  const rws = []
  for (const tr of el.rows) {
    const r = tr.getBoundingClientRect()
    rws.push({ top: r.top, height: r.height })
  }
  rows.value = rws

  visible.value = true
  updateHoverFromPointer()
  updateMenu(table)
}

// Flag every table wrapper that currently overflows horizontally (i.e. shows a
// scrollbar) with an `is-scrollable` class. CSS keys a small gap between the
// table and its scrollbar off it, so that gap only exists when the scrollbar does. Runs on
// every refresh independent of selection, so it also covers tables the caret
// isn't in and tables present on load.
function syncScrollableWrappers() {
  const editor = props.editor
  const dom = editor && !editor.isDestroyed ? editor.view?.dom : null
  if (!dom) return
  for (const wrapper of dom.querySelectorAll('.tableWrapper')) {
    wrapper.classList.toggle('is-scrollable', wrapper.scrollWidth > wrapper.clientWidth + 1)
  }
}

// Batch refreshes into an animation frame so a burst of transactions /
// scroll events only measures once, and always after the view has updated.
let frame = 0
function scheduleRefresh() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    syncScrollableWrappers()
    measure()
  })
}

// -----------------------------------------------------------------------
// Selection (click)
// -----------------------------------------------------------------------

function selectColumn(index) {
  const editor = props.editor
  const table = resolveActiveTable(editor)
  if (!table || index < 0 || index >= table.map.width) return

  menuHint = 'col'
  const cellPos = table.start + table.map.positionAt(0, index, table.node)
  const $cell = editor.state.doc.resolve(cellPos)
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.colSelection($cell)))
  editor.view.focus()
}

function selectRow(index) {
  const editor = props.editor
  const table = resolveActiveTable(editor)
  if (!table || index < 0 || index >= table.map.height) return

  menuHint = 'row'
  const cellPos = table.start + table.map.positionAt(index, 0, table.node)
  const $cell = editor.state.doc.resolve(cellPos)
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.rowSelection($cell)))
  editor.view.focus()
}

// -----------------------------------------------------------------------
// Add row / column
// -----------------------------------------------------------------------

function addColumnAtEnd() {
  const editor = props.editor
  const table = resolveActiveTable(editor)
  if (!table) return
  // Select the last column, then insert after it.
  selectColumn(table.map.width - 1)
  editor.chain().focus().addColumnAfter().run()
}

function addRowAtEnd() {
  const editor = props.editor
  const table = resolveActiveTable(editor)
  if (!table) return
  selectRow(table.map.height - 1)
  editor.chain().focus().addRowAfter().run()
}

// -----------------------------------------------------------------------
// Reorder (drag)
// -----------------------------------------------------------------------

// Which column/row index the pointer currently sits over.
function columnTargetAt(clientX) {
  const cols = columns.value
  for (let i = 0; i < cols.length; i++) {
    if (clientX < cols[i].left + cols[i].width) return i
  }
  return cols.length - 1
}

function rowTargetAt(clientY) {
  const rws = rows.value
  for (let i = 0; i < rws.length; i++) {
    if (clientY < rws[i].top + rws[i].height) return i
  }
  return rws.length - 1
}

function onHandleDown(event, axis, index) {
  // Left button only.
  if (event.button !== 0) return
  event.preventDefault()

  const table = resolveActiveTable(props.editor)
  if (!table) return
  dragPos = tableAnchorPos(table)

  drag.axis = axis
  drag.from = index
  drag.to = index
  drag.active = false
  drag.startX = event.clientX
  drag.startY = event.clientY
  drag.x = event.clientX
  drag.y = event.clientY

  window.addEventListener('mousemove', onDragMove)
  window.addEventListener('mouseup', onDragEnd)
}

function onDragMove(event) {
  if (!drag.active) {
    const moved = Math.max(
      Math.abs(event.clientX - drag.startX),
      Math.abs(event.clientY - drag.startY),
    )
    if (moved < DRAG_THRESHOLD) return
    drag.active = true
    document.body.style.cursor = 'grabbing'
  }
  drag.x = event.clientX
  drag.y = event.clientY
  drag.to = drag.axis === 'col' ? columnTargetAt(event.clientX) : rowTargetAt(event.clientY)
}

function onDragEnd() {
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  document.body.style.cursor = ''

  if (!drag.active) {
    // No real movement → treat as a click and select.
    if (drag.axis === 'col') selectColumn(drag.from)
    else selectRow(drag.from)
  } else if (drag.to !== drag.from && drag.to >= 0) {
    const editor = props.editor
    const options = { from: drag.from, to: drag.to, pos: dragPos }
    const command = drag.axis === 'col' ? moveTableColumn(options) : moveTableRow(options)
    command(editor.state, editor.view.dispatch)
    editor.view.focus()
  }

  drag.active = false
  drag.axis = null
  drag.from = -1
  drag.to = -1
}

// The drop indicator's position: a line on the leading edge of the target,
// matching the array-move semantics of moveTableColumn/Row (insert before the
// target when moving back, after it when moving forward).
function indicatorStyle() {
  if (drag.axis === 'col') {
    const target = columns.value[drag.to]
    if (!target) return null
    const x = drag.to < drag.from ? target.left : target.left + target.width
    return { left: x - 1 + 'px', top: box.top + 'px', width: '2px', height: box.height + 'px' }
  }
  const target = rows.value[drag.to]
  if (!target) return null
  const y = drag.to < drag.from ? target.top : target.top + target.height
  return { top: y - 1 + 'px', left: box.left + 'px', height: '2px', width: box.width + 'px' }
}

// A column handle's inline position. Its width is capped at HANDLE_MAX and it's
// centred over the column's top (falling back to the column's own width for a
// column narrower than the cap). While it's the one being dragged it follows the
// cursor horizontally (clamped to the table) to signal where the column is headed.
function colHandleStyle(col, i) {
  const width = Math.min(col.width, HANDLE_MAX)
  const style = {
    top: box.top - HANDLE - HANDLE_GAP + 'px',
    width: width + 'px',
    height: HANDLE + 'px',
    // Distance from the button's top edge down to the cell frame line it covers,
    // so the resting 4px line (a ::before) can sit exactly on that frame.
    '--_frame-offset': HANDLE + HANDLE_GAP + 'px',
  }
  if (drag.active && drag.axis === 'col' && drag.from === i) {
    style.left = Math.max(box.left, Math.min(drag.x - width / 2, box.left + box.width - width)) + 'px'
  } else {
    style.left = col.left + (col.width - width) / 2 + 'px'
  }
  return style
}

// A row handle's inline position. Its height is capped at HANDLE_MAX and it's
// centred over the row's left edge (falling back to the row's own height for a
// row shorter than the cap). Follows the cursor vertically while dragged.
function rowHandleStyle(row, i) {
  const height = Math.min(row.height, HANDLE_MAX)
  const style = {
    left: box.left - HANDLE - HANDLE_GAP + 'px',
    height: height + 'px',
    width: HANDLE + 'px',
    // Distance from the button's left edge across to the cell frame line it
    // covers, so the resting 4px line (a ::before) can sit on that frame.
    '--_frame-offset': HANDLE + HANDLE_GAP + 'px',
  }
  if (drag.active && drag.axis === 'row' && drag.from === i) {
    style.top = Math.max(box.top, Math.min(drag.y - height / 2, box.top + box.height - height)) + 'px'
  } else {
    style.top = row.top + (row.height - height) / 2 + 'px'
  }
  return style
}

// The "add row" bar sits along the table's bottom edge and spans its full width.
// On a wide table scrolled horizontally that width reaches past the wrapper, so
// the bar is clamped to the wrapper's visible range. It stops at the wrapper's
// edge instead of running out into the margins.
function addRowStyle() {
  const left = Math.max(box.left, clip.left)
  const right = Math.min(box.left + box.width, clip.right)
  return {
    top: box.top + box.height + GAP + 'px',
    left: left + 'px',
    width: Math.max(0, right - left) + 'px',
  }
}

// -----------------------------------------------------------------------
// Hover: Decide which cell's controls to show
// -----------------------------------------------------------------------

// Index of the rect (from columns/rows) that contains `coord`, or −1.
function indexAt(rects, coord, startKey, sizeKey) {
  for (let i = 0; i < rects.length; i++) {
    if (coord >= rects[i][startKey] && coord < rects[i][startKey] + rects[i][sizeKey]) return i
  }
  return -1
}

function updateHover(x, y) {
  if (!visible.value || drag.active) return

  // While the pointer is over our own controls (handles / add-buttons), keep
  // the current hover so they stay reachable across the gap around the table.
  const el = document.elementFromPoint(x, y)
  if (el && el.closest('.table-controls')) return

  const inside =
    x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
  if (inside) {
    hover.col = indexAt(columns.value, x, 'left', 'width')
    hover.row = indexAt(rows.value, y, 'top', 'height')
    return
  }

  // Just outside the table but within the control margin → keep the current
  // hover so a handle / add-button you're reaching for doesn't vanish under the
  // pointer. Beyond that margin, clear it.
  const margin = HANDLE + GAP + 24
  const near =
    x >= box.left - margin &&
    x <= box.left + box.width + margin &&
    y >= box.top - margin &&
    y <= box.top + box.height + margin
  if (!near) {
    hover.col = -1
    hover.row = -1
  }
}

function onPointerMove(event) {
  pointer.x = event.clientX
  pointer.y = event.clientY
  pointer.seen = true
  updateHover(pointer.x, pointer.y)
}

// Recompute hover from the last known pointer position, after a re-measure.
function updateHoverFromPointer() {
  if (pointer.seen) updateHover(pointer.x, pointer.y)
}

// Per-control visibility. During a drag, only the handle being dragged stays
// (following the cursor); everything else (cross-axis handles, add-buttons)
// steps aside. Otherwise controls track the hovered cell.
function showCol(i) {
  if (drag.active) return drag.axis === 'col' && drag.from === i
  return hover.col === i
}
// The row handles hug the table's left frame. Once that frame scrolls out of the
// wrapper's visible area (a wide table scrolled right), hide them. Otherwise
// they'd float in the left margin, detached from the now-clipped table.
function rowFrameVisible() {
  return box.left >= clip.left - 1
}
function showRow(i) {
  if (drag.active) return drag.axis === 'row' && drag.from === i
  return hover.row === i && rowFrameVisible()
}
function showAddCol() {
  return !drag.active && hover.col >= 0 && hover.col === columns.value.length - 1
}
function showAddRow() {
  return !drag.active && hover.row >= 0 && hover.row === rows.value.length - 1
}

// -----------------------------------------------------------------------
// Delete menu: Shown for a selected row / column
// -----------------------------------------------------------------------

// Derive the menu from the current selection: a whole-column CellSelection
// gives a column menu, a whole-row one a row menu. A selection that reads as
// both (degenerate 1×N / N×1 table) falls back to whichever handle set it.
function updateMenu(table) {
  const sel = props.editor.state.selection
  if (!(sel instanceof CellSelection)) {
    menu.type = null
    menu.index = -1
    return
  }

  const isCol = sel.isColSelection()
  const isRow = sel.isRowSelection()
  let type = null
  if (isCol && isRow) type = menuHint
  else if (isCol) type = 'col'
  else if (isRow) type = 'row'

  if (!type) {
    // A rectangular block selection, not a single row or column.
    menu.type = null
    menu.index = -1
    return
  }

  const rect = table.map.findCell(sel.$anchorCell.pos - table.start)
  menu.type = type
  menu.index = type === 'col' ? rect.left : rect.top
  menu.header = menu.index === 0 && isHeaderLine(table, type)
}

// Whether every cell in the table's first row (axis 'row') or first column
// (axis 'col') is a header cell, the same test TableKit's toggleHeaderRow /
// toggleHeaderColumn use to decide which way to toggle.
function isHeaderLine(table, axis) {
  const { map, node } = table
  const rect =
    axis === 'row'
      ? { left: 0, top: 0, right: map.width, bottom: 1 }
      : { left: 0, top: 0, right: 1, bottom: map.height }
  return map.cellsInRect(rect).every((pos) => node.nodeAt(pos)?.type.name === 'tableHeader')
}

// Menu placement. The column menu floats above its column (there's room above
// the table). The row menu can't go left (the left gutter is too narrow for a
// horizontal menu) so it sits at the start of the selected row, centred on it.
function menuStyle() {
  if (menu.type === 'col') {
    const col = columns.value[menu.index]
    if (!col) return null
    return {
      left: col.left + col.width / 2 + 'px',
      top: box.top - HANDLE - HANDLE_GAP - 4 + 'px',
      transform: 'translate(-50%, -100%)',
    }
  }
  const row = rows.value[menu.index]
  if (!row) return null
  return {
    top: row.top + row.height / 2 + 'px',
    left: box.left + GAP + 'px',
    transform: 'translateY(-50%)',
  }
}

function deleteSelected() {
  const editor = props.editor
  if (menu.type === 'col') editor.chain().focus().deleteColumn().run()
  else if (menu.type === 'row') editor.chain().focus().deleteRow().run()
}

// Turn the first row / first column into header cells (<th>) or back. The
// commands always act on the first row/column, whatever is selected, which is
// why the toggle is only offered when that row/column is the selected one.
function toggleHeader() {
  const editor = props.editor
  if (menu.type === 'col') editor.chain().focus().toggleHeaderColumn().run()
  else if (menu.type === 'row') editor.chain().focus().toggleHeaderRow().run()
}

// Empty the selected row/column's cells without removing them.
function clearSelected() {
  const editor = props.editor
  deleteCellSelection(editor.state, editor.view.dispatch)
  editor.view.focus()
}

// -----------------------------------------------------------------------
// Wiring: follow the editor and the viewport
// -----------------------------------------------------------------------

let bound = null
let resizeObserver = null

function bind(editor) {
  unbind()
  if (!editor) return
  // `transaction` covers both document and selection changes.
  editor.on('transaction', scheduleRefresh)
  // Reposition (not restructure) when the page scrolls or resizes. Capture so
  // scrolling inside any container is caught, not just the window.
  window.addEventListener('scroll', scheduleRefresh, true)
  window.addEventListener('resize', scheduleRefresh)
  // Track the pointer to drive which cell's controls are shown.
  window.addEventListener('mousemove', onPointerMove)
  // Catch layout changes that fire no transaction (container resize, fonts
  // loading, wrapping) by watching the editable element's own box.
  resizeObserver = new ResizeObserver(scheduleRefresh)
  resizeObserver.observe(editor.view.dom)
  bound = editor
  scheduleRefresh()
}

function unbind() {
  if (bound) bound.off('transaction', scheduleRefresh)
  window.removeEventListener('scroll', scheduleRefresh, true)
  window.removeEventListener('resize', scheduleRefresh)
  window.removeEventListener('mousemove', onPointerMove)
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  bound = null
}

// The editor prop starts null (useEditor's ref) and becomes the instance.
watch(() => props.editor, bind, { immediate: true })

onBeforeUnmount(() => {
  if (frame) cancelAnimationFrame(frame)
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  document.body.style.cursor = ''
  unbind()
})
</script>

<template>
  <div v-if="visible" class="table-controls">
    <!-- Column handles across the top -->
    <button
      v-for="(col, i) in columns"
      :key="'col-' + i"
      v-show="showCol(i)"
      type="button"
      class="table-controls__handle table-controls__handle--col"
      :class="{ 'is-dragging': drag.active && drag.axis === 'col' && drag.from === i }"
      :title="t('editorNote.table.columnHandle')"
      :style="colHandleStyle(col, i)"
      @mousedown="onHandleDown($event, 'col', i)"
      @click.prevent
    >
      <DragDots />
    </button>

    <!-- Row handles down the left -->
    <button
      v-for="(row, i) in rows"
      :key="'row-' + i"
      v-show="showRow(i)"
      type="button"
      class="table-controls__handle table-controls__handle--row"
      :class="{ 'is-dragging': drag.active && drag.axis === 'row' && drag.from === i }"
      :title="t('editorNote.table.rowHandle')"
      :style="rowHandleStyle(row, i)"
      @mousedown="onHandleDown($event, 'row', i)"
      @click.prevent
    >
      <DragDots />
    </button>

    <!-- Drop indicator shown while dragging -->
    <div
      v-if="drag.active && drag.to !== drag.from && indicatorStyle()"
      class="table-controls__indicator"
      :style="indicatorStyle()"
    />

    <!-- Add column, on the right edge -->
    <button
      v-show="showAddCol()"
      type="button"
      class="table-controls__add table-controls__add--col"
      :title="t('editorNote.table.addColumn')"
      :style="{
        left: box.left + box.width + GAP + 'px',
        top: box.top + 'px',
        height: box.height + 'px',
      }"
      @mousedown.prevent
      @click="addColumnAtEnd"
    >
      +
    </button>

    <!-- Add row, on the bottom edge -->
    <button
      v-show="showAddRow()"
      type="button"
      class="table-controls__add table-controls__add--row"
      :title="t('editorNote.table.addRow')"
      :style="addRowStyle()"
      @mousedown.prevent
      @click="addRowAtEnd"
    >
      +
    </button>

    <!-- Menu for the selected row / column -->
    <div
      v-if="menu.type && !drag.active && menuStyle()"
      class="table-controls__menu"
      :style="menuStyle()"
    >
      <!-- Header toggle, only for the first row / first column -->
      <template v-if="menu.index === 0">
        <button
          type="button"
          class="table-controls__menu-item"
          role="menuitemcheckbox"
          :aria-checked="menu.header"
          @mousedown.prevent
          @click="toggleHeader"
        >
          <HeaderIcon :axis="menu.type" />
          <span class="table-controls__menu-label">{{ menu.type === 'col' ? t('editorNote.table.headerColumn') : t('editorNote.table.headerRow') }}</span>
          <span class="table-controls__switch" :class="{ 'is-on': menu.header }" aria-hidden="true" />
        </button>
        <div class="table-controls__menu-divider" role="separator" />
      </template>

      <button
        type="button"
        class="table-controls__menu-item"
        @mousedown.prevent
        @click="clearSelected"
      >
        <ClearIcon />
        {{ menu.type === 'col' ? t('editorNote.table.clearColumn') : t('editorNote.table.clearRow') }}
      </button>
      <button
        type="button"
        class="table-controls__menu-item table-controls__menu-item--danger"
        @mousedown.prevent
        @click="deleteSelected"
      >
        <DeleteIcon />
        {{ menu.type === 'col' ? t('editorNote.table.deleteColumn') : t('editorNote.table.deleteRow') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* A viewport-fixed, click-through layer; only the controls themselves catch
   pointer events. */
.table-controls {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 20;
}

.table-controls__handle,
.table-controls__add {
  position: fixed;
  pointer-events: auto;
  padding: 0;
  border: 1px solid var(--note-table-add-button-border-color);
  background: transparent;
  color: var(--note-table-add-button-text-color);
  cursor: pointer;
  transition-property: background, color, border-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* Handle bars: thin strips hugging the top / left edges of the table, each
   centring a grip icon.

   At rest the button chrome is invisible.Oonly a 4px line (the ::before, on the
   cell frame) shows, while the full-size box stays as an easy hover target. On
   hover or while dragging the border, fill and grip dots fade in (see below). */
.table-controls__handle {
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  /* Stays position: fixed (from the rule above). That already contains the
     ::before line; don't switch to relative or the fixed coordinates break. */
  border-color: transparent;
  background: transparent;
}

/* Resting indicator: a 4px line centred on the cell frame the handle covers.
   `--_frame-offset` (set inline) locates that frame within the button box. */
.table-controls__handle::before {
  content: '';
  position: absolute;
  background: currentColor;
  border-radius: var(--radius-full);
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-controls__handle--col::before {
  left: 0;
  right: 0;
  height: 4px;
  top: calc(var(--_frame-offset) - 2px);
}

.table-controls__handle--row::before {
  top: 0;
  bottom: 0;
  width: 4px;
  left: calc(var(--_frame-offset) - 2px);
}

/* Grip icon, hidden until the button is revealed. Sized to the handle's
   thickness; rotated for column handles so the dots run along the bar. */
.table-controls__dots {
  width: 12px;
  height: 12px;
  flex: none;
  pointer-events: none;
  opacity: 0;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-controls__handle--col .table-controls__dots {
  transform: rotate(90deg);
}

.table-controls__handle--col {
  border-radius: var(--radius-xs);
}

.table-controls__handle--row {
  border-radius: var(--radius-xs);
}

/* Reveal the full button on hover / drag: the line gives way to the framed,
   filled grip. */
.table-controls__handle:hover,
.table-controls__handle.is-dragging {
  border-color: var(--note-table-handle-border-color-hover);
  background: var(--note-table-handle-background-hover);
  color: var(--note-table-handle-icon-color-hover);
}

.table-controls__handle:hover::before,
.table-controls__handle.is-dragging::before {
  opacity: 0;
}

.table-controls__handle:hover .table-controls__dots,
.table-controls__handle.is-dragging .table-controls__dots {
  opacity: 1;
}

.table-controls__handle.is-dragging {
  background: var(--note-table-handle-background-pressed);
  border-color: var(--note-table-handle-border-color-pressed);
  color: var(--note-table-handle-icon-color-pressed);
  cursor: grabbing;
  /* Ride above the drop indicator while following the cursor. */
  z-index: 22;
}

/* Line marking where the dragged row/column will drop. */
.table-controls__indicator {
  position: fixed;
  background: var(--note-table-drop-indicator-color);
  border-radius: var(--radius-full);
  pointer-events: none;
  z-index: 21;
}

/* "+" buttons: a thin strip on the right (column) / bottom (row) of the table. */
.table-controls__add {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--font-size-md);
  line-height: 1;
  border-radius: var(--radius-xs);
}

.table-controls__add--col {
  width: 18px;
}

.table-controls__add--row {
  height: 18px;
}

.table-controls__add:hover {
  background: var(--note-table-add-button-background-hover);
  color: var(--note-table-add-button-text-color-hover);
  border-color: var(--note-table-add-button-border-color-hover);
}

/* Menu for the selected row / column. Styled like the app's other menus
   (NoteMenu.vue, FileTreeContextMenu.vue): the shared --menu-* theme
   variables, rounded panel, rows that nudge right on hover. */
.table-controls__menu {
  position: fixed;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  min-width: 180px;
  padding: 8px;
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  font-size: var(--font-size-md);
  user-select: none;
  z-index: 23;
}

/* One row: icon + label. */
.table-controls__menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--menu-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  white-space: nowrap;
  text-align: left;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.table-controls__menu-item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.table-controls__menu-icon {
  width: 18px;
  height: 18px;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.table-controls__menu-item:hover .table-controls__menu-icon {
  color: inherit;
}

/* Delete row / column, in the same red as the file tree's Delete item. */
.table-controls__menu-item--danger,
.table-controls__menu-item--danger:hover,
.table-controls__menu-item--danger .table-controls__menu-icon {
  color: var(--menu-item-danger-text-color);
}

/* On/off switch at the end of the header toggle: the app's switch (as in the
   code block's menu), a pill with a knob that slides right and takes the menus'
   active colour when the header is on. */
.table-controls__switch {
  position: relative;
  flex: none;
  width: 30px;
  height: 17px;
  /* Adds to the item's 10px gap, so the label and switch don't crowd. */
  margin-left: 6px;
  border-radius: var(--radius-full);
  background: var(--switch-track-background);
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* The label grows to fill the item, pushing the switch to the far end when the
   menu is wider than this item. */
.table-controls__menu-label {
  flex: 1;
  text-align: left;
}

.table-controls__switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--switch-thumb-background);
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-controls__switch.is-on {
  background: var(--switch-track-background-checked);
}

.table-controls__switch.is-on::after {
  transform: translateX(13px);
}

/* Thin separator between the header toggle and Clear / Delete. */
.table-controls__menu-divider {
  display: block;
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}
</style>
