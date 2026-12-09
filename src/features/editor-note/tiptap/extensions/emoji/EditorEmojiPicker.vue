<!--
Hosts the shared EmojiPicker (src/shared/ui/emoji-picker) as a caret-anchored
popover. Opened by the editor's right-click menu ("Emoji"), which dispatches
OPEN_EMOJI_PICKER on the editor DOM.

The picked glyph is inserted at the caret as text; the Emoji extension turns it
into an emoji node right away (its appendTransaction converts emoji characters),
so it ends up the same as one chosen through ":". The popover then closes and
the editor gets focus back.

Self-contained like the other Editor* overlays: it takes the `editor` prop (null
on first render, since useEditor's ref starts empty).
-->

<script setup lang="ts">
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { EmojiPicker } from '@/shared/ui/emoji-picker'
import { OPEN_EMOJI_PICKER } from '../../events'

const props = defineProps<{ editor?: Editor | null }>()

const open = ref(false)
const popoverEl = ref<HTMLElement | null>(null)
const popoverStyle = ref<Record<string, string>>({})

// The gap between the caret and the picker, and the least room kept to the
// window's edges.
const GAP = 6
const MARGIN = 8

function openPicker() {
  if (!props.editor) return
  open.value = true
}

function close() {
  open.value = false
}

function choose(glyph: string) {
  close()
  props.editor?.chain().focus().insertContent(glyph).run()
}

// Under the caret, or above it when there's no room below; kept inside the
// window sideways. Run again once the picker's emoji have loaded, as that's when
// it reaches its full height.
function place() {
  const editor = props.editor
  const popover = popoverEl.value
  if (!editor || !popover) return
  const caret = editor.view.coordsAtPos(editor.state.selection.head)
  const { width, height } = popover.getBoundingClientRect()

  let top = caret.bottom + GAP
  if (top + height > window.innerHeight - MARGIN && caret.top - GAP - height >= MARGIN) {
    top = caret.top - GAP - height
  }
  const left = Math.max(MARGIN, Math.min(caret.left, window.innerWidth - MARGIN - width))
  popoverStyle.value = { top: `${top}px`, left: `${left}px` }
}

// Attach the open-trigger listener to the editor DOM once the editor exists.
watch(
  () => props.editor,
  (editor, _prev, onCleanup) => {
    if (!editor) return
    const dom = editor.view.dom
    dom.addEventListener(OPEN_EMOJI_PICKER, openPicker)
    onCleanup(() => dom.removeEventListener(OPEN_EMOJI_PICKER, openPicker))
  },
  { immediate: true },
)

// Close on a press outside the picker, on Escape (back to the editor), and when
// anything but the picker scrolls (it's fixed and would come loose from the
// caret). Listening only while open.
function onDocMouseDown(event: MouseEvent) {
  if (event.target instanceof Node && popoverEl.value?.contains(event.target)) return
  close()
}
function onDocKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  close()
  props.editor?.commands.focus()
}
function onDocScroll(event: Event) {
  if (event.target instanceof Node && popoverEl.value?.contains(event.target)) return
  close()
}

function listen(on: boolean) {
  const method = on ? 'addEventListener' : 'removeEventListener'
  document[method]('mousedown', onDocMouseDown as EventListener, true)
  document[method]('contextmenu', onDocMouseDown as EventListener, true)
  document[method]('keydown', onDocKeydown as EventListener, true)
  document[method]('scroll', onDocScroll, true)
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
  <Teleport to="body">
    <div v-if="open" ref="popoverEl" class="editor-emoji-popover" :style="popoverStyle">
      <EmojiPicker @select="choose" @ready="place" />
    </div>
  </Teleport>
</template>

<style scoped>
.editor-emoji-popover {
  position: fixed;
  z-index: 1000;
}
</style>
