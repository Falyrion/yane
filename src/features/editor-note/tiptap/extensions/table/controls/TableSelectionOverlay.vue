<script setup lang="ts">

// -----------------------------------------------------------------------
// TableSelectionOverlay
//
// Outlines the selected cells (a cell selection, or the cell holding the
// caret) with one frame around the whole block, and adds:
//   - a corner handle on each corner: drag it to grow or shrink the selection
//     (the opposite corner stays put)
//   - the cell-menu button, centred on the right edge: a small dot that grows
//     into a grip on hover; click it for TableCellMenu
// -----------------------------------------------------------------------

import { computed, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/core'
import { CellSelection, type Rect } from '@tiptap/pm/tables'
import { tableAt } from '../tableCommands'
import { nearestColumn, nearestRow, type TableGeometry } from './useTableOverlay'
import { cellButtonRect, cellsBox } from './layout'
import TableIcon from './TableIcon.vue'

const props = defineProps<{
  editor: Editor
  table: TableGeometry
  rect: Rect
  /** Whether the cell menu is open (the button stays shown, highlighted). */
  menuOpen: boolean
}>()

const emit = defineEmits<{
  open: []
  dragging: [value: boolean]
}>()

const { t } = useI18n()

const box = computed(() => cellsBox(props.table, props.rect))

const frameStyle = computed(() => {
  const b = box.value
  if (!b) return null
  // Sit on the cells' own border lines: one px out on the top/left (the borders
  // of the cells above/left of the block), flush on the right/bottom.
  return { left: b.left - 1 + 'px', top: b.top - 1 + 'px', width: b.width + 1 + 'px', height: b.height + 1 + 'px' }
})

const buttonStyle = computed(() => {
  const r = cellButtonRect(props.table, props.rect)
  return r && { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }
})

// -----------------------------------------------------------------------
// Corner drag: resize the selection
// -----------------------------------------------------------------------

type Corner = 'tl' | 'tr' | 'bl' | 'br'
const corners: Corner[] = ['tl', 'tr', 'bl', 'br']

// The grid slot that stays fixed while a corner is dragged (the opposite one).
let anchor: { row: number; col: number } | null = null

function onCornerDown(event: PointerEvent, corner: Corner) {
  if (event.button !== 0) return
  event.preventDefault()
  const r = props.rect
  anchor = {
    row: corner[0] === 't' ? r.bottom - 1 : r.top,
    col: corner[1] === 'l' ? r.right - 1 : r.left,
  }
  window.addEventListener('pointermove', onCornerMove)
  window.addEventListener('pointerup', onCornerUp)
  window.addEventListener('pointercancel', onCornerUp)
  emit('dragging', true)
}

function onCornerMove(event: PointerEvent) {
  if (!anchor) return
  const { state, view } = props.editor
  const table = tableAt(state.doc, props.table.pos)
  if (!table) return
  const { map, start } = table
  const head = { row: nearestRow(props.table, event.clientY), col: nearestColumn(props.table, event.clientX) }
  const anchorPos = start + map.map[anchor.row * map.width + anchor.col]
  const headPos = start + map.map[head.row * map.width + head.col]
  const current = state.selection
  if (current instanceof CellSelection && current.$anchorCell.pos === anchorPos && current.$headCell.pos === headPos) return
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, anchorPos, headPos)))
}

function onCornerUp() {
  stopListening()
  anchor = null
  emit('dragging', false)
  props.editor.view.focus()
}

function stopListening() {
  window.removeEventListener('pointermove', onCornerMove)
  window.removeEventListener('pointerup', onCornerUp)
  window.removeEventListener('pointercancel', onCornerUp)
}

onBeforeUnmount(() => {
  if (anchor) emit('dragging', false)
  stopListening()
})
</script>

<template>
  <div v-if="frameStyle" class="table-selection" :style="frameStyle">
    <span
      v-for="c in corners"
      :key="c"
      class="table-selection__corner"
      :class="'table-selection__corner--' + c"
      @pointerdown="onCornerDown($event, c)"
      @mousedown.prevent
    />
  </div>
  <button
    v-if="buttonStyle"
    type="button"
    class="table-selection__button"
    :class="{ 'is-open': menuOpen }"
    :style="buttonStyle"
    :title="t('editorNote.table.cellActions')"
    :aria-label="t('editorNote.table.cellActions')"
    aria-haspopup="menu"
    :aria-expanded="menuOpen"
    @mousedown.prevent
    @click="emit('open')"
  >
    <TableIcon name="grip" class="table-selection__grip" />
  </button>
</template>

<style scoped>
/* The frame around the selected cells. */
.table-selection {
  position: fixed;
  box-sizing: border-box;
  border: 2px solid var(--note-table-selection-border-color);
  border-radius: 2px;
  pointer-events: none;
  z-index: 21;
}

/* Grab areas on the corners, invisible. */
.table-selection__corner {
  position: absolute;
  width: 14px;
  height: 14px;
  pointer-events: auto;
  touch-action: none;
}

.table-selection__corner--tl { top: -8px; left: -8px; cursor: nwse-resize; }
.table-selection__corner--tr { top: -8px; right: -8px; cursor: nesw-resize; }
.table-selection__corner--bl { bottom: -8px; left: -8px; cursor: nesw-resize; }
.table-selection__corner--br { bottom: -8px; right: -8px; cursor: nwse-resize; }

/* The cell-menu button: its box is the full hover target; at rest only a
   small dot shows in its middle (the ::before), which grows into a filled
   circle with a grip on hover or while the menu is open. */
.table-selection__button {
  position: fixed;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--note-table-cell-button-icon-color);
  pointer-events: auto;
  cursor: pointer;
  z-index: 22;
}

.table-selection__button::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--note-table-selection-border-color);
  transform: scale(0.45);
  transition-property: transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-selection__button:hover::before,
.table-selection__button.is-open::before {
  transform: scale(1);
}

.table-selection__grip {
  position: relative;
  width: 14px;
  height: 14px;
  opacity: 0;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.table-selection__button:hover .table-selection__grip,
.table-selection__button.is-open .table-selection__grip {
  opacity: 1;
}
</style>
