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
import { currentPageUuid } from '../page-context/PageContext'

const props = defineProps<{ editor: any }>()

// Picker width (must match the panel's own width, for right-edge clamping).
const PICKER_WIDTH = 360

const open = ref(false)
const pos = ref({ left: 0, top: 0 })
const rootEl = ref<HTMLElement | null>(null)

// The page currently open in the editor, excluded from the list so a page can
// only reference OTHER pages, never itself.
const currentPageId = computed<string | null>(() =>
  props.editor ? currentPageUuid(props.editor) : null,
)

function openPicker() {
  const editor = props.editor
  if (!editor) return

  // Anchor just below the caret (viewport pixels, to pair with position: fixed),
  // clamped so a caret near the right edge doesn't push the panel off-screen.
  const coords = editor.view.coordsAtPos(editor.state.selection.from)
  const left = Math.max(8, Math.min(coords.left, window.innerWidth - PICKER_WIDTH - 8))
  const top = coords.bottom + 6
  pos.value = { left, top }
  open.value = true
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
  <div
    v-if="open"
    ref="rootEl"
    class="page-link-popover"
    :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
  >
    <PagePicker :exclude-uuid="currentPageId" @choose="choose" />
  </div>
</template>

<style scoped>
.page-link-popover {
  position: fixed;
  z-index: 1000;
}
</style>
