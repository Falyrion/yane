<script setup>
// -----------------------------------------------------------------------
// EditorTocBlock
//
// NodeView for the in-document `tocBlock` node. It renders the current heading
// list straight from the table-of-contents extension's storage
// (editor.storage.tableOfContents.content), so it needs no attributes of its
// own and updates as headings are added / renamed / removed (on transactions)
// and as the reader scrolls (on the scroller's scroll event). Clicking an entry scrolls
// the heading to the top of the note's scroll container.
//
// The block itself isn't editable text (an atom), so it's contenteditable=false
// and clicks on the rows are ours to handle.
// -----------------------------------------------------------------------

import { ref, onMounted, onBeforeUnmount } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { scrollHeadingIntoView } from './scrollToHeading'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const items = ref([])

// Pull the latest heading list from the extension storage. The stored array is
// rebuilt (new reference) whenever the headings or the active section change, so
// a reference check keeps unrelated transactions (typing elsewhere) from
// re-rendering the list.
let lastRef = null
function sync() {
  const content = props.editor?.storage?.tableOfContents?.content ?? []
  if (content === lastRef) return
  lastRef = content
  items.value = content
}

function rowIndent(level) {
  return `${(level - 1) * 16}px`
}

function scrollTo(item) {
  // Shared with the side mini-map, jumps the heading below the sticky TopBar.
  scrollHeadingIntoView(item)
}

// Scrolling changes the active section without a transaction: the extension
// rebuilds its list in its own scroll listener on the note's scroller (see
// TableOfContents.ts). So we listen to the same scroller and re-read on the next
// frame, after that rebuild has run whichever listener fired first; one read
// per frame however fast the wheel goes.
let scroller = null
let frame = 0
function onScroll() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    sync()
  })
}

onMounted(() => {
  sync()
  props.editor.on('transaction', sync)
  scroller = document.querySelector('.main-content')
  scroller?.addEventListener('scroll', onScroll, { passive: true })
})

onBeforeUnmount(() => {
  props.editor.off('transaction', sync)
  scroller?.removeEventListener('scroll', onScroll)
  if (frame) cancelAnimationFrame(frame)
})
</script>

<template>
  <NodeViewWrapper
    class="toc-block"
    data-type="table-of-contents"
    contenteditable="false"
  >
    <!-- <div class="toc-block__label">Table of contents</div> -->

    <div v-if="items.length" class="toc-block__list">
      <button
        v-for="(item, index) in items"
        :key="item.id"
        type="button"
        class="toc-block__row"
        :class="{ 'is-active': item.isActive }"
        :style="{ paddingLeft: rowIndent(item.level) }"
        :title="item.textContent"
        :data-drag-handle-anchor="index === 0 ? '' : null"
        @click="scrollTo(item)"
      >
        {{ item.textContent || t('editorNote.toc.untitledHeading') }}
      </button>
    </div>

    <div v-else class="toc-block__empty" data-drag-handle-anchor>{{ t('editorNote.toc.empty') }}</div>
  </NodeViewWrapper>
</template>

<style scoped>
.toc-block {
  /* padding: 10px 12px; */
  /* border: 1px solid var(--control-border-color, #373739); */
  border-radius: var(--radius-lg);
}

.toc-block__label {
  margin: 0 0 6px 2px;
  color: var(--note-table-of-contents-block-label-text-color);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  user-select: none;
}

.toc-block__list {
  display: flex;
  flex-direction: column;
}

/* Rows mirror the bubble-menu items, same colors, radius and transitions. */
.toc-block__row {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  /* border-radius: 10px; */
  background: transparent;
  /* color: var(--menu-text-color, #aaaaae); */
  color: var(--note-table-of-contents-block-item-text-color);
  font-size: var(--font-size-md);
  text-decoration: underline;
  line-height: 1.35;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.toc-block__row:hover {
  background: var(--control-background-hover);
  /* color: var(--control-text-color-hover, #fff); */
  box-shadow: var(--control-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

/* The section currently in view reads as the active item. */
.toc-block__row.is-active {
  color: var(--note-table-of-contents-block-item-text-color-selected);
  font-weight: 600;
  transition-property: background-color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.toc-block__empty {
  padding: 4px 10px;
  color: var(--note-table-of-contents-block-item-text-color);
  font-size: var(--font-size-md);
  font-style: italic;
}
</style>
