<script setup lang="ts">

// -----------------------------------------------------------------------
// TableLineMenu
//
// The menu shown when clicking a row or column handle. This contains:
// - Header row/column (first line only)
// - Move
// - Insert
// - Sort (only for columns)
// - Text color
// - Cell color
// - Alignment
// - Clear contents
// - Duplicate
// - Delete
//
// Every action works on the line by index (see tableCommands.ts), so it doesn't
// depend on the selection; an action that can't apply (e.g. moving the first
// column left) is left out or disabled.
// -----------------------------------------------------------------------

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/core'
import type { Command } from '@tiptap/pm/state'
import {
  clearCells,
  deleteLine,
  duplicateLine,
  insertLine,
  isHeaderLine,
  lineCount,
  lineRect,
  moveLine,
  sortByColumn,
  tableAt,
  type Axis,
} from '../tableCommands'
import TableIcon from './TableIcon.vue'
import TableMenuPanel from './TableMenuPanel.vue'
import TableFormatItems from './TableFormatItems.vue'
import type { TableIconName } from './icons'
import type { AnchorRect } from './types'

const props = defineProps<{
  editor: Editor
  tablePos: number
  axis: Axis
  index: number
  anchorRect: AnchorRect
  version: number
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

const table = computed(() => {
  void props.version
  return tableAt(props.editor.state.doc, props.tablePos)
})

const isCol = computed(() => props.axis === 'col')
const count = computed(() => (table.value ? lineCount(table.value, props.axis) : 0))
const rect = computed(() => (table.value ? lineRect(table.value, props.axis, props.index) : null))
const isHeader = computed(() => !!table.value && props.index === 0 && isHeaderLine(table.value, props.axis, 0))

// Whether a command applies right now (asked without dispatching).
function can(command: Command) {
  void props.version
  return command(props.editor.state)
}

// Run a command, give the editor its focus back and close the menu.
function run(command: Command, { keepOpen = false } = {}) {
  const { state, view } = props.editor
  command(state, view.dispatch)
  view.focus()
  if (!keepOpen) emit('close')
}

// The header toggles act on the table holding the selection; the handle that
// opened this menu selected this line, so that's this table.
function toggleHeader() {
  const chain = props.editor.chain().focus()
  if (isCol.value) chain.toggleHeaderColumn().run()
  else chain.toggleHeaderRow().run()
}

interface Item {
  key: string
  icon: TableIconName
  label: string
  command: Command
  danger?: boolean
}

const moveItems = computed<Item[]>(() => {
  const items: Item[] = []
  const before = isCol.value ? 'moveColumnLeft' : 'moveRowUp'
  const after = isCol.value ? 'moveColumnRight' : 'moveRowDown'
  if (props.index > 0) {
    items.push({ key: before, icon: isCol.value ? 'arrowLeft' : 'arrowUp', label: before, command: moveLine(props.tablePos, props.axis, props.index, props.index - 1) })
  }
  if (props.index < count.value - 1) {
    items.push({ key: after, icon: isCol.value ? 'arrowRight' : 'arrowDown', label: after, command: moveLine(props.tablePos, props.axis, props.index, props.index + 1) })
  }
  return items
})

const insertItems = computed<Item[]>(() =>
  isCol.value
    ? [
        { key: 'l', icon: 'insertColumnLeft', label: 'insertColumnLeft', command: insertLine(props.tablePos, 'col', props.index, 'before') },
        { key: 'r', icon: 'insertColumnRight', label: 'insertColumnRight', command: insertLine(props.tablePos, 'col', props.index, 'after') },
      ]
    : [
        { key: 'a', icon: 'insertRowAbove', label: 'insertRowAbove', command: insertLine(props.tablePos, 'row', props.index, 'before') },
        { key: 'b', icon: 'insertRowBelow', label: 'insertRowBelow', command: insertLine(props.tablePos, 'row', props.index, 'after') },
      ],
)

// Rows are sorted by a column; there's no sorting a row's cells.
const sortItems = computed<Item[]>(() =>
  isCol.value
    ? [
        { key: 'asc', icon: 'sortAsc', label: 'sortAsc', command: sortByColumn(props.tablePos, props.index, 'asc') },
        { key: 'desc', icon: 'sortDesc', label: 'sortDesc', command: sortByColumn(props.tablePos, props.index, 'desc') },
      ]
    : [],
)

const groups = computed(() => [moveItems.value, insertItems.value, sortItems.value].filter((g) => g.length))
</script>

<template>
  <TableMenuPanel :anchor-rect="anchorRect" placement="bottom-start" :aria-label="t(isCol ? 'editorNote.table.columnActions' : 'editorNote.table.rowActions')">
    <template v-if="table && rect">

      <!-- -----------------------------------------------------------------------------------
      Toggle for header column/row (only show if first column/row)
      ------------------------------------------------------------------------------------ -->

      <!-- Header toggle, only for the first row / first column -->
      <template v-if="index === 0">
        <button
          type="button"
          class="table-menu__item"
          role="menuitemcheckbox"
          :aria-checked="isHeader"
          @click="toggleHeader"
        >
          <TableIcon :name="isCol ? 'headerColumn' : 'headerRow'" class="table-menu__icon" />
          <span class="table-menu__label">{{ t(isCol ? 'editorNote.table.headerColumn' : 'editorNote.table.headerRow') }}</span>
          <span class="table-menu__switch" :class="{ 'is-on': isHeader }" aria-hidden="true" />
        </button>
        <div class="table-menu__divider" role="separator" />
      </template>

      <!-- -----------------------------------------------------------------------------------
      Buttons for formatting options (text color, cell color, aligmnent)
      ------------------------------------------------------------------------------------ -->

      <TableFormatItems :editor="editor" :table-pos="tablePos" :rect="rect" :version="version" @done="emit('close')" />
      
      <div class="table-menu__divider" role="separator" />

      <!-- -----------------------------------------------------------------------------------
      Buttons for move, insert, sort
      ------------------------------------------------------------------------------------ -->

      <template v-for="group in groups" :key="group[0].key">
        <button
          v-for="item in group"
          :key="item.key"
          type="button"
          class="table-menu__item"
          role="menuitem"
          :disabled="!can(item.command)"
          @click="run(item.command)"
        >
          <TableIcon :name="item.icon" class="table-menu__icon" />
          <span class="table-menu__label">{{ t('editorNote.table.' + item.label) }}</span>
        </button>
        <div class="table-menu__divider" role="separator" />
      </template>

      <!-- -----------------------------------------------------------------------------------
      Duplicate
      ------------------------------------------------------------------------------------ -->

      <button
        type="button"
        class="table-menu__item"
        role="menuitem"
        @click="run(duplicateLine(props.tablePos, props.axis, props.index))"
      >
        <TableIcon name="duplicate" class="table-menu__icon" />
        <span class="table-menu__label">{{ t(isCol ? 'editorNote.table.duplicateColumn' : 'editorNote.table.duplicateRow') }}</span>
      </button>

      <!-- -----------------------------------------------------------------------------------
      Clear content
      ------------------------------------------------------------------------------------ -->

      <button
        type="button"
        class="table-menu__item table-menu__item--danger"
        role="menuitem"
        @click="run(clearCells(tablePos, rect))"
      >
        <TableIcon name="clear" class="table-menu__icon" />
        <span class="table-menu__label">{{ t(isCol ? 'editorNote.table.clearColumn' : 'editorNote.table.clearRow') }}</span>
      </button>

      <!-- -----------------------------------------------------------------------------------
      Delete
      ------------------------------------------------------------------------------------ -->

      <button
        type="button"
        class="table-menu__item table-menu__item--danger"
        role="menuitem"
        @click="run(deleteLine(props.tablePos, props.axis, props.index))"
      >
        <TableIcon name="delete" class="table-menu__icon" />
        <span class="table-menu__label">{{ t(isCol ? 'editorNote.table.deleteColumn' : 'editorNote.table.deleteRow') }}</span>
      </button>

    </template>
  </TableMenuPanel>
</template>
