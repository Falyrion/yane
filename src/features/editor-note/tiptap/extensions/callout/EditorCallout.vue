<script setup lang="ts">
// -----------------------------------------------------------------------
// EditorCallout
//
// The NodeView for `callout`: two columns, the emoji on the left and the
// callout's blocks (<NodeViewContent>) on the right.
//
//   emoji button  → opens the shared EmojiPicker; a pick sets node.attrs.emoji
//   content       → the editable blocks, like the inside of a quote
//
// The emoji column is contenteditable="false", so ProseMirror treats it as
// chrome, not document text. The picker is teleported to <body> and positioned
// under the button: inside the editor its search field would be taken for
// document text, and the editor's box could clip it.
// -----------------------------------------------------------------------

import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { EmojiPicker } from '@/shared/ui/emoji-picker'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const emoji = computed<string>(() => props.node.attrs.emoji)

const open = ref(false)
const buttonEl = ref<HTMLButtonElement | null>(null)
const popoverEl = ref<HTMLElement | null>(null)
const popoverStyle = ref<Record<string, string>>({})

// The gap between the button and the picker, and the least room kept to the
// window's edges.
const GAP = 6
const MARGIN = 8

function togglePicker() {
  if (!props.editor.isEditable) return
  open.value = !open.value
}

function close() {
  open.value = false
}

function choose(glyph: string) {
  props.updateAttributes({ emoji: glyph })
  close()
  // Back to where the caret was, so typing carries on in the note.
  props.editor.commands.focus()
}

// Under the button, or above it when there's no room below; kept inside the
// window sideways. Run again once the picker's emoji have loaded, as that's when
// it reaches its full height.
function place() {
  const button = buttonEl.value
  const popover = popoverEl.value
  if (!button || !popover) return
  const anchor = button.getBoundingClientRect()
  const { width, height } = popover.getBoundingClientRect()

  let top = anchor.bottom + GAP
  if (top + height > window.innerHeight - MARGIN && anchor.top - GAP - height >= MARGIN) {
    top = anchor.top - GAP - height
  }
  const left = Math.max(MARGIN, Math.min(anchor.left, window.innerWidth - MARGIN - width))
  popoverStyle.value = { top: `${top}px`, left: `${left}px` }
}

// Close on a press outside the picker and its button, on Escape, and when
// anything but the picker scrolls (the picker is fixed and would come loose from
// the button). Listening only while open.
function onDocMouseDown(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Node)) return
  if (popoverEl.value?.contains(target) || buttonEl.value?.contains(target)) return
  close()
}
function onDocKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  close()
  props.editor.commands.focus()
}
function onDocScroll(event: Event) {
  if (event.target instanceof Node && popoverEl.value?.contains(event.target)) return
  close()
}

function listen(on: boolean) {
  if (on) {
    document.addEventListener('mousedown', onDocMouseDown, true)
    document.addEventListener('keydown', onDocKeydown, true)
    document.addEventListener('scroll', onDocScroll, true)
  } else {
    document.removeEventListener('mousedown', onDocMouseDown, true)
    document.removeEventListener('keydown', onDocKeydown, true)
    document.removeEventListener('scroll', onDocScroll, true)
  }
}

watch(open, (isOpen) => {
  listen(isOpen)
  if (!isOpen) return
  // Transparent until placed, so it never flashes at the window's corner. Not
  // `visibility: hidden`, which would stop the picker focusing its search field.
  popoverStyle.value = { opacity: '0' }
  nextTick(place)
})

onBeforeUnmount(() => listen(false))
</script>

<template>
  <NodeViewWrapper class="callout" data-type="callout">
    <div class="callout__icon" contenteditable="false">
      <!-- mousedown stops here, so the editor neither moves the caret nor selects
           the whole callout when the button is pressed. -->
      <button
        ref="buttonEl"
        type="button"
        class="callout__emoji"
        :class="{ 'is-open': open }"
        :aria-label="t('editorNote.callout.changeEmoji', { emoji })"
        :aria-expanded="open"
        @mousedown.prevent.stop
        @click="togglePicker"
      >
        {{ emoji }}
      </button>
    </div>

    <NodeViewContent class="callout__content" />

    <Teleport to="body">
      <div v-if="open" ref="popoverEl" class="callout-emoji-popover" :style="popoverStyle">
        <EmojiPicker @select="choose" @ready="place" />
      </div>
    </Teleport>
  </NodeViewWrapper>
</template>

<style scoped>
/* The box itself and both columns are styled in style/main.css, next to the
   quote, so the printed note (which uses the same DOM) matches. */

.callout-emoji-popover {
  position: fixed;
  z-index: 1000;
}
</style>
