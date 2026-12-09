<script setup lang="ts">
// -----------------------------------------------------------------------
// EditorTimelineBlock
//
// NodeView for the `timelineBlock` node: the thin Tiptap adapter around the
// editor-agnostic TimelineView (see timeline/). It hands the node's attributes
// (title, scale, items) to the view and writes the view's edits back with
// updateAttributes, so each edit is one undo step.
//
// The wrapper is contenteditable=false and swallows mousedown, so a press inside
// the timeline selects or scrolls it instead of creating a ProseMirror node
// selection (which a stray Backspace would then delete).
// -----------------------------------------------------------------------

import { computed } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import TimelineView from './timeline/TimelineView.vue'
import { readItems, type TimelineItem } from './timeline/items'
import { scaleById, type ScaleId } from './timeline/scales'
import { currentPageUuid, openPage } from '../page-context/PageContext'

const props = defineProps(nodeViewProps)

const title = computed(() => (typeof props.node.attrs.title === 'string' ? props.node.attrs.title : ''))
const scale = computed(() => scaleById(props.node.attrs.scale).id)
const items = computed(() => readItems(props.node.attrs.items))

// Edits can still arrive while the editor tears down (a name being typed is saved
// when its menu closes), when there's no document left to write them to.
function update(attrs: Record<string, unknown>) {
  if (props.editor.isDestroyed) return
  props.updateAttributes(attrs)
}

function setTitle(value: string) {
  update({ title: value })
}

function setScale(value: ScaleId) {
  update({ scale: value })
}

function setItems(value: TimelineItem[]) {
  update({ items: value })
}

// The page this timeline is on (an item can't link to it), and opening a linked page,
// both through the editor's page context like page reference blocks.
const pageUuid = currentPageUuid(props.editor)

function openLinked(uuid: string) {
  if (!props.editor.isDestroyed) openPage(props.editor, uuid)
}

function undo() {
  if (!props.editor.isDestroyed) props.editor.commands.undo()
}

function redo() {
  if (!props.editor.isDestroyed) props.editor.commands.redo()
}
</script>

<template>
  <NodeViewWrapper class="timeline-block" data-type="timeline-block" contenteditable="false" @mousedown.stop>
    <TimelineView
      :title="title"
      :scale="scale"
      :items="items"
      @update:title="setTitle"
      @update:scale="setScale"
      @update:items="setItems"
      :current-page-id="pageUuid"
      @undo="undo"
      @redo="redo"
      @open-page="openLinked"
    />
  </NodeViewWrapper>
</template>
