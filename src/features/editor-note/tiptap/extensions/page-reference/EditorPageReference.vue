<script setup lang="ts">
// -----------------------------------------------------------------------
// EditorPageReference
//
// NodeView for the inline `pageReference` node. The node stores only `pageId`;
// the title + icon are resolved live from the index (the files store) so a
// renamed target updates instantly and a deleted one degrades to a "Page
// deleted" tombstone. Clicking an existing reference opens that page in the
// editor.
//
// The reference is an inline atom (contenteditable=false) inside the text, so
// it is a <span> and wraps with the line like a weblink. The clicks are ours.
// Navigation goes through PageContext, so it works regardless of the node
// view's injection context.
// -----------------------------------------------------------------------

import { computed } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { PageIcon, useFilesStore, type PageNode } from '@/features/pages'
import { openPage } from '../page-context/PageContext'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const filesStore = useFilesStore()

const pageId = computed<string | null>(() => (props.node.attrs.pageId as string | null) ?? null)

// Resolved target page, or null when the reference is dead (target deleted, or
// the id was never valid). Reactive: renames/deletes reflect immediately.
const target = computed<PageNode | null>(() =>
  pageId.value ? filesStore.findPage(pageId.value) : null,
)

// Ctrl/Cmd+click and a middle click open the page in a new tab, as for any link.
function open(event: MouseEvent) {
  const inNewTab = event.button === 1 || event.ctrlKey || event.metaKey
  if (target.value) openPage(props.editor, target.value.uuid, inNewTab)
}
</script>

<template>
  <NodeViewWrapper
    as="span"
    class="page-ref"
    :class="{ 'page-ref--selected': props.selected }"
    data-type="page-reference"
    contenteditable="false"
  >
    <!-- Live reference: icon + title, opens the page on click. -->
    <span
      v-if="target"
      role="link"
      class="page-ref__link"
      @click="open"
      @mousedown.middle.prevent
      @auxclick.middle.prevent="open"
      ><span class="page-ref__icon"><PageIcon :type="target.type" :icon="target.icon" /></span
      ><span class="page-ref__title">{{ target.title }}</span></span
    >

    <!-- Dead reference: the target page no longer exists. -->
    <span v-else class="page-ref__tombstone"
      ><span class="page-ref__icon"
        ><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg></span
      ><span class="page-ref__title">{{ t('editorNote.pageDeleted') }}</span></span
    >
  </NodeViewWrapper>
</template>

<style scoped>
/* The reference flows with the text; the title may wrap like any word run. */
.page-ref__link,
.page-ref__tombstone {
  padding: 0 2px;
  border-radius: var(--radius-sm);
  color: var(--note-page-reference-text-color);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.page-ref__link {
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.page-ref__link:hover {
  background: var(--control-background-hover);
}

/* Picked as a whole (click beside it and arrow onto it, or drag-select). */
.page-ref--selected .page-ref__link,
.page-ref--selected .page-ref__tombstone {
  background: var(--control-background-hover);
}

.page-ref__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.2em;
  height: 1.2em;
  margin-right: 0.25em;
  vertical-align: -0.2em;
  line-height: 1;
}

.page-ref__icon svg {
  width: 1.1em;
  height: 1.1em;
  fill: currentColor;
}

.page-ref__title {
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}

/* Tombstone (muted, non-interactive) */
.page-ref__tombstone {
  color: var(--note-page-reference-deleted-text-color);
  cursor: default;
}

.page-ref__tombstone .page-ref__title {
  font-weight: 400;
  font-style: italic;
  text-decoration: none;
}
</style>
