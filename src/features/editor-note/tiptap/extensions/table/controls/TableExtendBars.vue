<script setup lang="ts">

// -----------------------------------------------------------------------
// TableExtendBars
//
// The "+" bars along the hovered table's right edge (columns) and bottom edge
// (rows). The right bar shows while a cell in the last column is hovered, the
// bottom bar while one in the last row is; at the corner cell both show.
//   - click: adds one column / row at the end
//   - drag: away from the table adds one per column width / row height
//             dragged; back towards it removes the empty ones again (never a
//             line with content, never the last one; see removableLinesAtEnd)
// -----------------------------------------------------------------------

import { computed, reactive, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/core'
import { addLinesAtEnd, lineCount, removeEmptyLinesAtEnd, tableAt, type Axis } from '../tableCommands'
import type { TableGeometry } from './useTableOverlay'
import { BAR, BAR_GAP } from './layout'
import TableIcon from './TableIcon.vue'

const props = defineProps<{
  editor: Editor
  table: TableGeometry
  hoverRow: number
  hoverCol: number
}>()

const emit = defineEmits<{ dragging: [value: boolean] }>()

const { t } = useI18n()

const DRAG_THRESHOLD = 4

// `applied` is how many lines this drag has added so far (negative: removed).
const drag = reactive({ pressed: false, active: false, axis: 'row' as Axis, start: 0, step: 40, applied: 0 })

const showColumnBar = computed(() =>
  drag.pressed ? drag.axis === 'col' : props.hoverCol >= 0 && props.hoverCol === props.table.columns.length - 1,
)
const showRowBar = computed(() =>
  drag.pressed ? drag.axis === 'row' : props.hoverRow >= 0 && props.hoverRow === props.table.rows.length - 1,
)

// The column bar hugs the table's right edge, so it only shows while that edge
// is inside the scroll wrapper's visible range.
const columnBarStyle = computed(() => {
  const g = props.table
  const right = g.left + g.width
  if (right > g.clipRight + 1) return null
  return { left: right + BAR_GAP + 'px', top: g.top + 'px', width: BAR + 'px', height: g.height + 'px' }
})

// The row bar spans the table's width, clipped to the wrapper's visible range.
// It sits below the wrapper's horizontal scrollbar when there is one, so it
// doesn't cover it.
const rowBarStyle = computed(() => {
  const g = props.table
  const left = Math.max(g.left, g.clipLeft)
  const right = Math.min(g.left + g.width, g.clipRight)
  if (right - left < 8) return null
  const top = Math.max(g.top + g.height, g.clipBottom) + BAR_GAP
  return { left: left + 'px', top: top + 'px', width: right - left + 'px', height: BAR + 'px' }
})

function onPointerDown(event: PointerEvent, axis: Axis) {
  if (event.button !== 0) return
  event.preventDefault()
  const g = props.table
  // One line per the size of the current last line (but never a tiny step).
  const last = axis === 'row' ? g.rows[g.rows.length - 1]?.height : g.columns[g.columns.length - 1]?.width
  Object.assign(drag, {
    pressed: true,
    active: false,
    axis,
    start: axis === 'row' ? event.clientY : event.clientX,
    step: Math.max(24, last ?? 40),
    applied: 0,
  })
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  emit('dragging', true)
}

function count(): number {
  const table = tableAt(props.editor.state.doc, props.table.pos)
  return table ? lineCount(table, drag.axis) : 0
}

function onPointerMove(event: PointerEvent) {
  const delta = (drag.axis === 'row' ? event.clientY : event.clientX) - drag.start
  if (!drag.active) {
    if (Math.abs(delta) < DRAG_THRESHOLD) return
    drag.active = true
    document.body.style.cursor = drag.axis === 'row' ? 'row-resize' : 'col-resize'
  }
  const target = Math.round(delta / drag.step)
  const diff = target - drag.applied
  if (diff === 0) return
  const { state, view } = props.editor
  if (diff > 0) {
    addLinesAtEnd(props.table.pos, drag.axis, diff)(state, view.dispatch)
    drag.applied += diff
  } else {
    const before = count()
    removeEmptyLinesAtEnd(props.table.pos, drag.axis, -diff)(state, view.dispatch)
    drag.applied -= before - count()
  }
}

function onPointerUp() {
  stopListening()
  if (!drag.pressed) return
  if (!drag.active) {
    const { state, view } = props.editor
    addLinesAtEnd(props.table.pos, drag.axis, 1)(state, view.dispatch)
  }
  drag.pressed = false
  drag.active = false
  emit('dragging', false)
  props.editor.view.focus()
}

function stopListening() {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  document.body.style.cursor = ''
}

onBeforeUnmount(() => {
  if (drag.pressed) emit('dragging', false)
  stopListening()
})
</script>

<template>
  <button
    v-if="showColumnBar && columnBarStyle"
    type="button"
    class="table-extend table-extend--col"
    :class="{ 'is-dragging': drag.active && drag.axis === 'col' }"
    :style="columnBarStyle"
    :title="t('editorNote.table.addColumnTooltip')"
    :aria-label="t('editorNote.table.addColumnTooltip')"
    @pointerdown="onPointerDown($event, 'col')"
    @mousedown.prevent
    @click.prevent
  >
    <TableIcon name="plus" class="table-extend__icon" />
  </button>
  <button
    v-if="showRowBar && rowBarStyle"
    type="button"
    class="table-extend table-extend--row"
    :class="{ 'is-dragging': drag.active && drag.axis === 'row' }"
    :style="rowBarStyle"
    :title="t('editorNote.table.addRowTooltip')"
    :aria-label="t('editorNote.table.addRowTooltip')"
    @pointerdown="onPointerDown($event, 'row')"
    @mousedown.prevent
    @click.prevent
  >
    <TableIcon name="plus" class="table-extend__icon" />
  </button>
</template>

<style scoped>
.table-extend {
  position: fixed;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: var(--radius-full);
  background: var(--note-table-add-button-background);
  color: var(--note-table-add-button-text-color);
  pointer-events: auto;
  transition-property: background-color, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-extend--col {
  cursor: col-resize;
}

.table-extend--row {
  cursor: row-resize;
}

.table-extend:hover,
.table-extend.is-dragging {
  background: var(--note-table-add-button-background-hover);
  color: var(--note-table-add-button-text-color-hover);
}

.table-extend__icon {
  width: 12px;
  height: 12px;
  flex: none;
  pointer-events: none;
}
</style>
