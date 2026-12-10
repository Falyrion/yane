<script setup lang="ts">

// -----------------------------------------------------------------------
// TableFormatItems
//
// The "Text color", "Cell color" and "Alignment" rows, shared by the
// row/column menu and the cell menu. They act on a rectangle of cells (`rect`)
// in the table at `tablePos`:
// - text color: the Color mark on all the text in those cells
// - cell color: the cells' `backgroundColor` attribute
// - alignment: the cells' `align` and `verticalAlign` attributes
//
// A choice shows as active when every cell (or every piece of text) shares it.
// -----------------------------------------------------------------------

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/core'
import { CellSelection, type Rect } from '@tiptap/pm/tables'
import { editorColors } from '../../bubble-menu/colors'
import { cellsInRect, setCellsAttrs, tableAt } from '../tableCommands'
import TableIcon from './TableIcon.vue'
import TableSubmenu from './TableSubmenu.vue'
import type { TableIconName } from './icons'

const props = defineProps<{
  editor: Editor
  tablePos: number
  rect: Rect
  /** Bumped on every transaction, so the active marks re-read the document. */
  version: number
}>()

const emit = defineEmits<{ done: [] }>()

const { t } = useI18n()


const horizontal: { value: string; icon: TableIconName; label: string }[] = [
  { value: 'left', icon: 'alignLeft', label: 'editorNote.table.alignLeft' },
  { value: 'center', icon: 'alignCenter', label: 'editorNote.table.alignCenter' },
  { value: 'right', icon: 'alignRight', label: 'editorNote.table.alignRight' },
]

const vertical: { value: string; icon: TableIconName; label: string }[] = [
  { value: 'top', icon: 'alignTop', label: 'editorNote.table.alignTop' },
  { value: 'middle', icon: 'alignMiddle', label: 'editorNote.table.alignMiddle' },
  { value: 'bottom', icon: 'alignBottom', label: 'editorNote.table.alignBottom' },
]

function cells() {
  const table = tableAt(props.editor.state.doc, props.tablePos)
  return table ? cellsInRect(table, props.rect) : []
}

// The value every target cell shares for an attribute (null standing for
// `fallback`), or undefined when they differ.
function shared(name: string, fallback: string | null) {
  void props.version
  const values = new Set(cells().map((c) => c.node.attrs[name] ?? fallback))
  return values.size === 1 ? [...values][0] : undefined
}

const activeAlign = computed(() => shared('align', 'left'))
const activeVerticalAlign = computed(() => shared('verticalAlign', 'top'))
const activeBackground = computed(() => shared('backgroundColor', null))

// The text color all the text in the cells shares (null = none), or undefined
// when it's mixed.
const activeTextColor = computed(() => {
  void props.version
  const colors = new Set<string | null>()
  for (const { node } of cells()) {
    node.descendants((child) => {
      if (child.isText) {
        const mark = child.marks.find((m) => m.type.name === 'textStyle')
        colors.add((mark?.attrs.color as string | undefined) || null)
      }
    })
  }
  if (colors.size === 0) return null
  return colors.size === 1 ? [...colors][0] : undefined
})

function setAttrs(attrs: Record<string, unknown>) {
  const { state, view } = props.editor
  setCellsAttrs(props.tablePos, props.rect, attrs)(state, view.dispatch)
}

// Select the target cells, so the Color mark commands (which follow the
// selection's ranges, one per cell) reach all their text.
function selectCells() {
  const table = tableAt(props.editor.state.doc, props.tablePos)
  if (!table) return false
  const { map, start } = table
  const anchor = start + map.map[props.rect.top * map.width + props.rect.left]
  const head = start + map.map[(props.rect.bottom - 1) * map.width + (props.rect.right - 1)]
  const { state, view } = props.editor
  view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, anchor, head)))
  return true
}

function setTextColor(color: string | null) {
  if (!selectCells()) return
  if (color) props.editor.chain().focus().setColor(color).run()
  else props.editor.chain().focus().unsetColor().run()
  emit('done')
}

function setBackground(color: string | null) {
  setAttrs({ backgroundColor: color })
  emit('done')
}

// An alignment choice closes the menu, as a color does.
function setAlignment(attrs: Record<string, unknown>) {
  setAttrs(attrs)
  emit('done')
}
</script>

<template>
  <TableSubmenu icon="textColor" :label="t('editorNote.table.textColor')">
    <button
      v-for="c in editorColors"
      :key="c.value"
      type="button"
      class="table-menu__item"
      :class="{ 'is-active': activeTextColor === c.value }"
      role="menuitemradio"
      :aria-checked="activeTextColor === c.value"
      @click="setTextColor(c.value)"
    >
      <span class="table-menu__dot" :style="{ background: c.value }" />
      <span class="table-menu__label">{{ t(c.name) }}</span>
      <TableIcon v-if="activeTextColor === c.value" name="check" class="table-menu__check" />
    </button>
    <button type="button" class="table-menu__item" @click="setTextColor(null)">
      <span class="table-menu__dot table-menu__dot--none">✕</span>
      <span class="table-menu__label">{{ t('editorNote.bubbleMenu.removeColor') }}</span>
    </button>
  </TableSubmenu>

  <TableSubmenu icon="cellColor" :label="t('editorNote.table.cellColor')">
    <button
      v-for="c in editorColors"
      :key="c.value"
      type="button"
      class="table-menu__item"
      :class="{ 'is-active': activeBackground === c.value }"
      role="menuitemradio"
      :aria-checked="activeBackground === c.value"
      @click="setBackground(c.value)"
    >
      <span class="table-menu__dot" :style="{ background: c.value }" />
      <span class="table-menu__label">{{ t(c.name) }}</span>
      <TableIcon v-if="activeBackground === c.value" name="check" class="table-menu__check" />
    </button>
    <button type="button" class="table-menu__item" @click="setBackground(null)">
      <span class="table-menu__dot table-menu__dot--none">✕</span>
      <span class="table-menu__label">{{ t('editorNote.bubbleMenu.removeColor') }}</span>
    </button>
  </TableSubmenu>

  <TableSubmenu icon="alignment" :label="t('editorNote.table.alignment')">
    <button
      v-for="a in horizontal"
      :key="a.value"
      type="button"
      class="table-menu__item"
      :class="{ 'is-active': activeAlign === a.value }"
      role="menuitemradio"
      :aria-checked="activeAlign === a.value"
      @click="setAlignment({ align: a.value === 'left' ? null : a.value })"
    >
      <TableIcon :name="a.icon" class="table-menu__icon" />
      <span class="table-menu__label">{{ t(a.label) }}</span>
      <TableIcon v-if="activeAlign === a.value" name="check" class="table-menu__check" />
    </button>
    <div class="table-menu__divider" role="separator" />
    <button
      v-for="a in vertical"
      :key="a.value"
      type="button"
      class="table-menu__item"
      :class="{ 'is-active': activeVerticalAlign === a.value }"
      role="menuitemradio"
      :aria-checked="activeVerticalAlign === a.value"
      @click="setAlignment({ verticalAlign: a.value === 'top' ? null : a.value })"
    >
      <TableIcon :name="a.icon" class="table-menu__icon" />
      <span class="table-menu__label">{{ t(a.label) }}</span>
      <TableIcon v-if="activeVerticalAlign === a.value" name="check" class="table-menu__check" />
    </button>
  </TableSubmenu>
</template>
