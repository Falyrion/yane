<script setup lang="ts">

// -----------------------------------------------------------------------
// TableHandles
//
// The two handles of the hovered cell: one on its column's top edge and one on
// its row's left edge. At rest a handle is a small pill lying on the table's
// border. On hover, while its menu is open or while it's dragged it grows
// into a framed box with a six-dot grip. A handle is dual-purpose:
//   - clicking opens the row/column menu (EditorTableControls selects
//     the line and shows TableLineMenu)
//   - dragging reorders the line. The handle follows the pointer, the
//     line being moved is tinted, and a drop line marks where it will land.
//
// While a line's menu is open only its handle shows, highlighted.
// -----------------------------------------------------------------------

import { computed, reactive, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/core'
import { moveLine, type Axis } from '../tableCommands'
import { nearestColumn, nearestRow, type TableGeometry } from './useTableOverlay'
import { columnHandleRect, rowHandleRect, HANDLE, HANDLE_GAP } from './layout'
import TableIcon from './TableIcon.vue'
import type { AnchorRect } from './types'

const props = defineProps<{
  editor: Editor
  table: TableGeometry
  hoverRow: number
  hoverCol: number
  /** The line whose menu is open, if any. */
  active: { axis: Axis; index: number } | null
}>()

const emit = defineEmits<{
  /** A handle was clicked (not dragged). */
  open: [axis: Axis, index: number]
  /** A drag started (true) or ended (false). */
  dragging: [value: boolean]
}>()

const { t } = useI18n()

// How far the pointer must move before a press turns from a click into a drag.
const DRAG_THRESHOLD = 4

const drag = reactive({ pressed: false, active: false, axis: 'col' as Axis, from: -1, to: -1, startX: 0, startY: 0, x: 0, y: 0 })

// Which column / row handle shows: the dragged one, else the open menu's line,
// else the hovered cell's.
const colIndex = computed(() => {
  if (drag.active) return drag.axis === 'col' ? drag.from : -1
  if (props.active) return props.active.axis === 'col' ? props.active.index : -1
  return props.hoverCol
})

const rowIndex = computed(() => {
  if (drag.active) return drag.axis === 'row' ? drag.from : -1
  if (props.active) return props.active.axis === 'row' ? props.active.index : -1
  return props.hoverRow
})

function px(rect: AnchorRect) {
  return { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' }
}

// A handle's box; while it's being dragged it follows the pointer along its
// axis, kept within the table. `--_frame-offset` is the distance from the box's
// outer edge to the table's border line, where the resting pill is drawn.
function handleStyle(axis: Axis, index: number) {
  const rect = axis === 'col' ? columnHandleRect(props.table, index) : rowHandleRect(props.table, index)
  if (!rect) return null
  if (drag.active && drag.axis === axis) {
    const g = props.table
    if (axis === 'col') rect.left = Math.max(g.left, Math.min(drag.x - rect.width / 2, g.left + g.width - rect.width))
    else rect.top = Math.max(g.top, Math.min(drag.y - rect.height / 2, g.top + g.height - rect.height))
  }
  return { ...px(rect), '--_frame-offset': HANDLE + HANDLE_GAP + 'px' }
}

const colStyle = computed(() => (colIndex.value >= 0 ? handleStyle('col', colIndex.value) : null))
const rowStyle = computed(() => (rowIndex.value >= 0 ? handleStyle('row', rowIndex.value) : null))

// The line being dragged, tinted where it currently is.
const sourceStyle = computed(() => {
  if (!drag.active) return null
  const g = props.table
  if (drag.axis === 'col') {
    const c = g.columns[drag.from]
    return c && { left: c.left + 'px', top: g.top + 'px', width: c.width + 'px', height: g.height + 'px' }
  }
  const r = g.rows[drag.from]
  return r && { left: g.left + 'px', top: r.top + 'px', width: g.width + 'px', height: r.height + 'px' }
})

// The drop line: on the target's leading edge when moving back, its trailing
// edge when moving forward (moveLine's array-move semantics).
const indicatorStyle = computed(() => {
  if (!drag.active || drag.to === drag.from || drag.to < 0) return null
  const g = props.table
  if (drag.axis === 'col') {
    const c = g.columns[drag.to]
    if (!c) return null
    const x = drag.to < drag.from ? c.left : c.left + c.width
    return { left: x - 1 + 'px', top: g.top + 'px', width: '2px', height: g.height + 'px' }
  }
  const r = g.rows[drag.to]
  if (!r) return null
  const y = drag.to < drag.from ? r.top : r.top + r.height
  return { left: g.left + 'px', top: y - 1 + 'px', width: g.width + 'px', height: '2px' }
})

function onPointerDown(event: PointerEvent, axis: Axis, index: number) {
  if (event.button !== 0) return
  event.preventDefault()
  Object.assign(drag, { pressed: true, active: false, axis, from: index, to: index, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY })
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
}

function onPointerMove(event: PointerEvent) {
  if (!drag.active) {
    if (Math.max(Math.abs(event.clientX - drag.startX), Math.abs(event.clientY - drag.startY)) < DRAG_THRESHOLD) return
    drag.active = true
    document.body.style.cursor = 'grabbing'
    emit('dragging', true)
  }
  drag.x = event.clientX
  drag.y = event.clientY
  drag.to = drag.axis === 'col' ? nearestColumn(props.table, event.clientX) : nearestRow(props.table, event.clientY)
}

function onPointerUp() {
  stopListening()
  if (!drag.pressed) return
  drag.pressed = false
  if (!drag.active) {
    emit('open', drag.axis, drag.from)
    return
  }
  const { axis, from, to } = drag
  drag.active = false
  emit('dragging', false)
  if (to >= 0 && to !== from) {
    const { state, view } = props.editor
    moveLine(props.table.pos, axis, from, to)(state, view.dispatch)
    view.focus()
  }
}

function stopListening() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  document.body.style.cursor = ''
}

onBeforeUnmount(() => {
  stopListening()
  if (drag.active) emit('dragging', false)
})
</script>

<template>
  <div v-if="sourceStyle" class="table-handles__source" :style="sourceStyle" />
  <div v-if="indicatorStyle" class="table-handles__indicator" :style="indicatorStyle" />

  <button
    v-if="colStyle"
    type="button"
    class="table-handles__handle table-handles__handle--col"
    :class="{
      'is-active': active?.axis === 'col' && active.index === colIndex,
      'is-dragging': drag.active && drag.axis === 'col',
    }"
    :style="colStyle"
    :title="t('editorNote.table.columnHandleTooltip')"
    :aria-label="t('editorNote.table.columnActions')"
    aria-haspopup="menu"
    @pointerdown="onPointerDown($event, 'col', colIndex)"
    @mousedown.prevent
    @click.prevent
  >
    <TableIcon name="dragGrip" class="table-handles__icon" />
  </button>

  <button
    v-if="rowStyle"
    type="button"
    class="table-handles__handle table-handles__handle--row"
    :class="{
      'is-active': active?.axis === 'row' && active.index === rowIndex,
      'is-dragging': drag.active && drag.axis === 'row',
    }"
    :style="rowStyle"
    :title="t('editorNote.table.rowHandleTooltip')"
    :aria-label="t('editorNote.table.rowActions')"
    aria-haspopup="menu"
    @pointerdown="onPointerDown($event, 'row', rowIndex)"
    @mousedown.prevent
    @click.prevent
  >
    <TableIcon name="dragGrip" class="table-handles__icon" />
  </button>
</template>

<style scoped>
/* A handle on a column's top edge / a row's left edge.

   At rest the button's own frame and fill are invisible: only a 4px pill (the
   ::before, lying on the table's border line) shows, while the full box stays
   an easy hover target. On hover, while its menu is open or while it's
   dragged, the pill gives way to the framed, filled box with the grip. */
.table-handles__handle {
  position: fixed;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--note-table-handle-color);
  cursor: grab;
  touch-action: none; /* a finger drags it too, instead of scrolling */
  /* Above the selection outline, the drag tint / drop line (21) and the
     cell-menu button (22); below the menus (25). */
  z-index: 23;
  transition-property: background-color, border-color, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* The resting pill. `--_frame-offset` (set inline) places it on the border line
   within the box. Stays position: fixed (above), which already contains it. */
.table-handles__handle::before {
  content: '';
  position: absolute;
  background: currentColor;
  border-radius: var(--radius-full);
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-handles__handle--col::before {
  left: 0;
  right: 0;
  height: 4px;
  top: calc(var(--_frame-offset) - 2px);
}

.table-handles__handle--row::before {
  top: 0;
  bottom: 0;
  width: 4px;
  left: calc(var(--_frame-offset) - 2px);
}

.table-handles__handle:hover,
.table-handles__handle.is-active,
.table-handles__handle.is-dragging {
  border-color: var(--note-table-handle-border-color-hover);
  background: var(--note-table-handle-background-hover);
  color: var(--note-table-handle-icon-color-hover);
}

.table-handles__handle:hover::before,
.table-handles__handle.is-active::before,
.table-handles__handle.is-dragging::before {
  opacity: 0;
}

/* Its menu is open, or it's being dragged. */
.table-handles__handle.is-active,
.table-handles__handle.is-dragging {
  border-color: var(--note-table-handle-background-pressed);
  background: var(--note-table-handle-background-pressed);
  color: var(--note-table-handle-icon-color-pressed);
}

.table-handles__handle.is-dragging {
  cursor: grabbing;
}

/* The grip, hidden until the box shows. Upright on a row handle, turned so the
   dots run along the bar on a column handle. */
.table-handles__icon {
  width: 12px;
  height: 12px;
  flex: none;
  pointer-events: none;
  opacity: 0;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-handles__handle--col .table-handles__icon {
  transform: rotate(90deg);
}

.table-handles__handle:hover .table-handles__icon,
.table-handles__handle.is-active .table-handles__icon,
.table-handles__handle.is-dragging .table-handles__icon {
  opacity: 1;
}

/* The line being dragged, tinted in place. */
.table-handles__source {
  position: fixed;
  background: color-mix(in srgb, var(--note-table-drop-indicator-color) 14%, transparent);
  pointer-events: none;
  z-index: 21;
}

/* Where the dragged line will drop. */
.table-handles__indicator {
  position: fixed;
  background: var(--note-table-drop-indicator-color);
  border-radius: var(--radius-full);
  pointer-events: none;
  z-index: 21;
}

/* A finger needs more than the handle's own size. */
@media (pointer: coarse) {
  .table-handles__handle::after {
    content: '';
    position: absolute;
    inset: -10px;
  }
}
</style>
