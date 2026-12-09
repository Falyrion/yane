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

const props = defineProps({
  editor: {
    type: Object,
    default: null,
  },
})

// Picker width (must match the component's own width, for right-edge clamping).
const PICKER_WIDTH = 400

const open = ref(false)
const pos = ref({ left: 0, top: 0 })
const rootEl = ref(null)

function openPicker() {
  const editor = props.editor
  if (!editor) return

  // Anchor just below the caret. coordsAtPos returns viewport-relative pixels,
  // which pair with the popover's `position: fixed`. Clamp to the viewport so a
  // caret near the right/bottom edge doesn't push the panel off-screen.
  const coords = editor.view.coordsAtPos(editor.state.selection.from)
  const left = Math.max(8, Math.min(coords.left, window.innerWidth - PICKER_WIDTH - 8))
  const top = coords.bottom + 6
  pos.value = { left, top }
  open.value = true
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
  <div
    v-if="open"
    ref="rootEl"
    class="special-characters-popover"
    :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
  >
    <SpecialCharacterPicker @select="insertChar" />
  </div>
</template>

<style scoped>
.special-characters-popover {
  position: fixed;
  z-index: 1000;
}
</style>
