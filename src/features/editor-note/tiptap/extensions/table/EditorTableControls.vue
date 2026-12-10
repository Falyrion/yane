<script setup lang="ts">

// -----------------------------------------------------------------------
// EditorTableControls
//
// The controls around tables, painted as a viewport-fixed overlay:
// - TableHandles: a pill above the hovered cell's column and one left of its
//   row. Click opens the row/column menu (TableLineMenu); drag reorders.
// - TableExtendBars: "+" bars on the right / bottom edge while the last
//   column / row is hovered. Click adds one; drag adds or removes several.
// - TableSelectionOverlay: a frame around the selected cells (or the caret's
//   cell), corner handles to resize the selection, and a button for the cell
//   menu (TableCellMenu: merge / split, color, alignment, clear).
//
// Why an overlay instead of a NodeView: TableKit already installs its own
// NodeView (TableView) to render the <colgroup> that drives column resizing.
// Replacing it would mean re-implementing that, so the controls are a separate
// layer that measures the rendered tables (controls/useTableOverlay.ts) and
// draws on top of them.
//
// The actions themselves are plain ProseMirror commands in tableCommands.ts.
// -----------------------------------------------------------------------

import { computed, ref, watch, onBeforeUnmount } from 'vue'
import type { Editor } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { selectLine, type Axis } from './tableCommands'
import { useTableOverlay } from './controls/useTableOverlay'
import { cellButtonRect, handleRect } from './controls/layout'
import TableHandles from './controls/TableHandles.vue'
import TableExtendBars from './controls/TableExtendBars.vue'
import TableSelectionOverlay from './controls/TableSelectionOverlay.vue'
import TableLineMenu from './controls/TableLineMenu.vue'
import TableCellMenu from './controls/TableCellMenu.vue'

const props = defineProps<{ editor?: Editor | null }>()

const { state, setLocked } = useTableOverlay(() => props.editor)

// Bumped on every transaction, so the menus re-read the document (which Vue
// can't track) to update what's active or available.
const version = ref(0)
const bump = () => version.value++
watch(
  () => props.editor,
  (editor, previous) => {
    previous?.off('transaction', bump)
    editor?.on('transaction', bump)
  },
  { immediate: true },
)

// -----------------------------------------------------------------------
// Drags: while one is under way the hover is frozen and the other controls
// step aside.
// -----------------------------------------------------------------------

type DragKind = 'handle' | 'extend' | 'corner'
const drag = ref<DragKind | null>(null)

function setDrag(kind: DragKind, active: boolean) {
  if (active) {
    drag.value = kind
    closeMenu()
  } else if (drag.value === kind) {
    drag.value = null
  }
}

// -----------------------------------------------------------------------
// Menus: one at a time, either a row/column menu (anchored to its handle in
// the hovered table) or the cell menu (anchored to the button on the
// selection outline).
// -----------------------------------------------------------------------

type MenuState = { kind: 'line'; axis: Axis; index: number } | { kind: 'cell' } | null
const menu = ref<MenuState>(null)

watch(
  () => !!menu.value || !!drag.value,
  (locked) => setLocked(locked),
)

function closeMenu() {
  menu.value = null
}

function openLineMenu(axis: Axis, index: number) {
  const editor = props.editor
  const table = state.hover.table
  if (!editor || !table) return
  const current = menu.value
  if (current?.kind === 'line' && current.axis === axis && current.index === index) {
    closeMenu()
    return
  }
  // Select the line first: it shows what the menu acts on, and the header
  // toggles and the Color mark work on the selection.
  selectLine(table.pos, axis, index)(editor.state, editor.view.dispatch)
  editor.view.focus()
  menu.value = { kind: 'line', axis, index }
}

function openCellMenu() {
  const editor = props.editor
  const table = state.selection.table
  const rect = state.selection.rect
  if (!editor || !table || !rect) return
  if (menu.value?.kind === 'cell') {
    closeMenu()
    return
  }
  // A caret in a cell becomes a selection of that cell, so merge / split and
  // the Color mark have cells to work on.
  if (!(editor.state.selection instanceof CellSelection)) {
    const { selection, doc } = editor.state
    const $cell = selection.$head
    for (let depth = $cell.depth; depth > 0; depth--) {
      const role = $cell.node(depth).type.spec.tableRole
      if (role === 'cell' || role === 'header_cell') {
        editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(doc, $cell.before(depth))))
        break
      }
    }
  }
  editor.view.focus()
  menu.value = { kind: 'cell' }
}

const lineMenu = computed(() => {
  const m = menu.value
  const table = state.hover.table
  if (m?.kind !== 'line' || !table) return null
  const anchor = handleRect(table, m.axis, m.index)
  return anchor && { tablePos: table.pos, axis: m.axis, index: m.index, anchor }
})

const cellMenu = computed(() => {
  const table = state.selection.table
  const rect = state.selection.rect
  if (menu.value?.kind !== 'cell' || !table || !rect) return null
  const anchor = cellButtonRect(table, rect)
  return anchor && { tablePos: table.pos, rect, anchor }
})

// A menu whose anchor went away (its table or line was deleted, scrolled out of
// the wrapper, the selection left the table) closes.
watch([menu, lineMenu, cellMenu], () => {
  if ((menu.value?.kind === 'line' && !lineMenu.value) || (menu.value?.kind === 'cell' && !cellMenu.value)) closeMenu()
})

// Close on a press outside the controls, or on Escape.
function onWindowPointerDown(event: PointerEvent) {
  const target = event.target as Element | null
  if (!target?.closest?.('.table-controls')) closeMenu()
}

function onWindowKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  closeMenu()
  props.editor?.view.focus()
}

watch(
  () => !!menu.value,
  (open) => {
    if (open) {
      window.addEventListener('pointerdown', onWindowPointerDown, true)
      window.addEventListener('keydown', onWindowKeyDown, true)
    } else {
      window.removeEventListener('pointerdown', onWindowPointerDown, true)
      window.removeEventListener('keydown', onWindowKeyDown, true)
    }
  },
)

onBeforeUnmount(() => {
  props.editor?.off('transaction', bump)
  window.removeEventListener('pointerdown', onWindowPointerDown, true)
  window.removeEventListener('keydown', onWindowKeyDown, true)
})

const showSelection = computed(
  () => !!state.selection.table && !!state.selection.rect && drag.value !== 'handle' && drag.value !== 'extend',
)
</script>

<template>
  <div v-if="editor" class="table-controls">
    <TableHandles
      v-if="state.hover.table && drag !== 'corner' && drag !== 'extend'"
      :editor="editor"
      :table="state.hover.table"
      :hover-row="state.hover.row"
      :hover-col="state.hover.col"
      :active="lineMenu ? { axis: lineMenu.axis, index: lineMenu.index } : null"
      @open="openLineMenu"
      @dragging="setDrag('handle', $event)"
    />

    <TableExtendBars
      v-if="state.hover.table && !menu && drag !== 'handle' && drag !== 'corner'"
      :editor="editor"
      :table="state.hover.table"
      :hover-row="state.hover.row"
      :hover-col="state.hover.col"
      @dragging="setDrag('extend', $event)"
    />

    <TableSelectionOverlay
      v-if="showSelection && state.selection.table && state.selection.rect"
      :editor="editor"
      :table="state.selection.table"
      :rect="state.selection.rect"
      :menu-open="menu?.kind === 'cell'"
      @open="openCellMenu"
      @dragging="setDrag('corner', $event)"
    />

    <TableLineMenu
      v-if="lineMenu"
      :key="lineMenu.axis + lineMenu.index"
      :editor="editor"
      :table-pos="lineMenu.tablePos"
      :axis="lineMenu.axis"
      :index="lineMenu.index"
      :anchor-rect="lineMenu.anchor"
      :version="version"
      @close="closeMenu"
    />

    <TableCellMenu
      v-if="cellMenu"
      :editor="editor"
      :table-pos="cellMenu.tablePos"
      :rect="cellMenu.rect"
      :anchor-rect="cellMenu.anchor"
      :version="version"
      @close="closeMenu"
    />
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
</style>
