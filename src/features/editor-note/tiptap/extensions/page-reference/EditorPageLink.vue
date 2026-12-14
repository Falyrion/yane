<script setup lang="ts">
// -----------------------------------------------------------------------
// EditorPageLink
//
// Caret-anchored picker for linking to an EXISTING page. Opened by the "Link to
// page" slash item, which dispatches OPEN_PAGE_LINK on the editor DOM (the slash
// command only has { editor, range }, so it signals us via a DOM event rather
// than touching component state).
//
// The search itself is the shared PagePicker. Picking a page inserts a
// pageReference block to it and closes.
//
// Self-contained like the other Editor* overlays: it just takes the `editor`
// prop (which may be null on first render, useEditor's ref starts null).
// -----------------------------------------------------------------------

import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { PagePicker } from '@/features/pages'
import { OPEN_PAGE_LINK } from '../../events'
import { useCaretPopover } from '../../useCaretPopover'
import { currentPageUuid } from '../page-context/PageContext'

const props = defineProps<{ editor: any }>()

const open = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const popoverStyle = useCaretPopover(rootEl, () => props.editor)

// The page currently open in the editor, excluded from the list so a page can
// only reference OTHER pages, never itself.
const currentPageId = computed<string | null>(() =>
  props.editor ? currentPageUuid(props.editor) : null,
)

function openPicker() {
  if (props.editor) open.value = true
}

function closePicker() {
  open.value = false
}

// Insert a reference to the chosen page at the caret, then close.
function choose({ uuid }: { uuid: string }) {
  props.editor?.chain().focus().insertPageReference(uuid).run()
  closePicker()
}

// Attach the open-trigger listener once the editor exists (prop is null on first
// render). Re-runs / cleans up if the editor swaps.
watch(
  () => props.editor,
  (editor, _prev, onCleanup) => {
    if (!editor) return
    const dom = editor.view.dom
    const handler = () => openPicker()
    dom.addEventListener(OPEN_PAGE_LINK, handler)
    onCleanup(() => dom.removeEventListener(OPEN_PAGE_LINK, handler))
  },
  { immediate: true },
)

// Dismiss on an outside click or Escape. mousedown (capture) so it fires before
// the editor handles the press; clicks inside the popover keep it open.
function onDocMouseDown(event: MouseEvent) {
  if (!open.value) return
  if (rootEl.value && event.target instanceof Node && rootEl.value.contains(event.target)) return
  closePicker()
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closePicker()
}
onMounted(() => {
  document.addEventListener('mousedown', onDocMouseDown, true)
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocMouseDown, true)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="rootEl" class="page-link-popover" :style="popoverStyle">
      <PagePicker :exclude-uuid="currentPageId" @choose="choose" />
    </div>
  </Teleport>
</template>

<style scoped>
/* A flex box, so the picker in it shrinks along and scrolls inside. */
.page-link-popover {
  position: fixed;
  z-index: 1000;
  display: flex;
  max-width: calc(100vw - 16px);
  max-height: var(--menu-room, 100vh);
}
</style>
