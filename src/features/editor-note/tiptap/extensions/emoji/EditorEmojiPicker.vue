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
import { ref, watch, onBeforeUnmount } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { EmojiPicker } from '@/shared/ui/emoji-picker'
import { OPEN_EMOJI_PICKER } from '../../events'
import { useCaretPopover } from '../../useCaretPopover'

const props = defineProps<{ editor?: Editor | null }>()

const open = ref(false)
const popoverEl = ref<HTMLElement | null>(null)
const popoverStyle = useCaretPopover(popoverEl, () => props.editor)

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
// anything but the picker scrolls. Listening only while open.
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

watch(open, listen)

onBeforeUnmount(() => listen(false))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="popoverEl" class="editor-emoji-popover" :style="popoverStyle">
      <EmojiPicker @select="choose" />
    </div>
  </Teleport>
</template>

<style scoped>
/* A flex box, so the picker in it shrinks along and scrolls inside. */
.editor-emoji-popover {
  position: fixed;
  z-index: 1000;
  display: flex;
  max-width: calc(100vw - 16px);
  max-height: var(--menu-room, 100vh);
}
</style>
