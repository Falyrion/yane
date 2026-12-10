<script setup lang="ts">

// -----------------------------------------------------------------------
// TableCellMenu
//
// The menu that opens when clicking the button on the selection outline.
// This conmtains:
// - Merge cells
// - Split cell
// - Text color
// - Cell color
// - Text alignment
// - Clear contents
//
// Merge and split act on the cell selection, which EditorTableControls sets
// to exactly `rect` before opening this menu; the rest act on `rect` directly.
// -----------------------------------------------------------------------

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/core'
import type { Command } from '@tiptap/pm/state'
import { mergeCells, splitCell, type Rect } from '@tiptap/pm/tables'
import { clearCells } from '../tableCommands'
import TableIcon from './TableIcon.vue'
import TableMenuPanel from './TableMenuPanel.vue'
import TableFormatItems from './TableFormatItems.vue'
import type { AnchorRect } from './types'

const props = defineProps<{
  editor: Editor
  tablePos: number
  rect: Rect
  anchorRect: AnchorRect
  version: number
}>()

const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()

const canMerge = computed(() => {
  void props.version
  return mergeCells(props.editor.state)
})

const canSplit = computed(() => {
  void props.version
  return splitCell(props.editor.state)
})

function run(command: Command) {
  const { state, view } = props.editor
  command(state, view.dispatch)
  view.focus()
  emit('close')
}
</script>

<template>
  <TableMenuPanel :anchor-rect="anchorRect" placement="bottom-start" :aria-label="t('editorNote.table.cellActions')">
    
    <template v-if="canMerge || canSplit">
      <button v-if="canMerge" type="button" class="table-menu__item" role="menuitem" @click="run(mergeCells)">
        <TableIcon name="merge" class="table-menu__icon" />
        <span class="table-menu__label">{{ t('editorNote.table.mergeCells') }}</span>
      </button>
      <button v-if="canSplit" type="button" class="table-menu__item" role="menuitem" @click="run(splitCell)">
        <TableIcon name="split" class="table-menu__icon" />
        <span class="table-menu__label">{{ t('editorNote.table.splitCell') }}</span>
      </button>
      <div class="table-menu__divider" role="separator" />
    </template>

    <TableFormatItems :editor="editor" :table-pos="tablePos" :rect="rect" :version="version" @done="emit('close')" />

    <button type="button" class="table-menu__item" role="menuitem" @click="run(clearCells(tablePos, rect))">
      <TableIcon name="clear" class="table-menu__icon" />
      <span class="table-menu__label">{{ t('editorNote.table.clearCells') }}</span>
    </button>

  </TableMenuPanel>
</template>
