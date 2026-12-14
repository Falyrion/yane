<script setup>
// -----------------------------------------------------------------------
// EditorSpecialCharacters
//
// Hosts the shared SpecialCharacterPicker (src/shared/ui/special-character-picker)
// as a caret-anchored popover. Opened by the "Special Character" slash item,
// which dispatches OPEN_SPECIAL_CHARACTERS on the editor DOM (the slash command
// only has { editor, range }, so it signals us via a DOM event rather than
// touching component state).
//
// Each picked glyph is inserted as plain text at the current selection. The
// popover stays open so several characters can be added in a row; it closes on
// an outside click or Escape.
//
// Self-contained like the other Editor* overlays: it just takes the `editor`
// prop (which may be null on first render, useEditor's ref starts null).
// -----------------------------------------------------------------------

import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { SpecialCharacterPicker } from '@/shared/ui/special-character-picker'
import { OPEN_SPECIAL_CHARACTERS } from '../../events'
import { useCaretPopover } from '../../useCaretPopover'

const props = defineProps({
  editor: {
    type: Object,
    default: null,
  },
})

const open = ref(false)
const rootEl = ref(null)
const popoverStyle = useCaretPopover(rootEl, () => props.editor)

function openPicker() {
  if (props.editor) open.value = true
}

function closePicker() {
  open.value = false
}

// Insert the chosen glyph as text at the current selection. We deliberately do
// NOT call focus() so the picker's search box keeps focus for the next pick;
// insertContent applies to the retained selection regardless of DOM focus.
function insertChar(char) {
  props.editor?.commands.insertContent(char)
}

// Attach the open-trigger listener to the editor DOM once the editor exists
// (the prop is null on first render). Re-runs / cleans up if the editor swaps.
watch(
  () => props.editor,
  (editor, _prev, onCleanup) => {
    if (!editor) return
    const dom = editor.view.dom
    const handler = () => openPicker()
    dom.addEventListener(OPEN_SPECIAL_CHARACTERS, handler)
    onCleanup(() => dom.removeEventListener(OPEN_SPECIAL_CHARACTERS, handler))
  },
  { immediate: true },
)

// Dismiss on an outside click or Escape. mousedown (not click) so it fires
// before the editor handles the press. Clicks inside the popover keep it open.
function onDocMouseDown(event) {
  if (!open.value) return
  if (rootEl.value && event.target instanceof Node && rootEl.value.contains(event.target)) return
  closePicker()
}
function onKeydown(event) {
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
    <div v-if="open" ref="rootEl" class="special-characters-popover" :style="popoverStyle">
      <SpecialCharacterPicker @select="insertChar" />
    </div>
  </Teleport>
</template>

<style scoped>
/* A flex box, so the picker in it shrinks along and scrolls inside. */
.special-characters-popover {
  position: fixed;
  z-index: 1000;
  display: flex;
  max-width: calc(100vw - 16px);
  max-height: var(--menu-room, 100vh);
}
</style>
