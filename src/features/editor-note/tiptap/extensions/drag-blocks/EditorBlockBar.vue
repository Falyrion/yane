<!--
The actions for whole blocks on touch screens, where the drag handle can't be used: it
follows a mouse, and a phone has no room for it beside the text (see EditorDragHandle).
A bar at the bottom of the screen, above the on-screen keyboard, while the note has the
focus. It acts on the block the caret is in.
-->

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { useI18n } from 'vue-i18n'
import { isNarrowScreen, isTouchScreen } from '@/shared/screen'
import { blockAtCaret, deleteBlock, duplicateBlock, insertBelow, moveBlock, type Block } from './blockActions'

const { t } = useI18n()

const props = defineProps<{ editor?: Editor | null }>()

// -----------------------------------------------------------------------
// When it shows
// -----------------------------------------------------------------------

const focused = ref(false)
watch(
  () => props.editor,
  (editor, _prev, onCleanup) => {
    focused.value = editor?.isFocused ?? false
    if (!editor) return
    const onFocus = () => { focused.value = true }
    const onBlur = () => { focused.value = false }
    editor.on('focus', onFocus)
    editor.on('blur', onBlur)
    onCleanup(() => {
      editor.off('focus', onFocus)
      editor.off('blur', onBlur)
    })
  },
  { immediate: true },
)

// The same screens the drag handle is hidden on.
const shown = computed(() => focused.value && !!props.editor?.isEditable && (isNarrowScreen.value || isTouchScreen.value))

// -----------------------------------------------------------------------
// Above the keyboard
// -----------------------------------------------------------------------

// Where the keyboard doesn't resize the page (iOS) it covers the bottom of it, and only
// the visual viewport tells how much. Not while zoomed in, which shrinks that one as well.
const keyboardHeight = ref(0)

function measureKeyboard() {
  const viewport = window.visualViewport
  if (!viewport || viewport.scale > 1.05) keyboardHeight.value = 0
  else keyboardHeight.value = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
}

onMounted(() => {
  measureKeyboard()
  window.visualViewport?.addEventListener('resize', measureKeyboard)
  window.visualViewport?.addEventListener('scroll', measureKeyboard)
})
onBeforeUnmount(() => {
  window.visualViewport?.removeEventListener('resize', measureKeyboard)
  window.visualViewport?.removeEventListener('scroll', measureKeyboard)
})

// -----------------------------------------------------------------------
// Actions
// -----------------------------------------------------------------------

const canMoveUp = computed(() => shown.value && moveBlock(props.editor!.state, -1))
const canMoveDown = computed(() => shown.value && moveBlock(props.editor!.state, 1))

function move(direction: -1 | 1) {
  const { state, view } = props.editor!
  moveBlock(state, direction, view.dispatch)
}

function withBlock(action: (editor: Editor, block: Block) => unknown) {
  const block = blockAtCaret(props.editor!.state)
  if (block) void action(props.editor!, block)
}
</script>

<template>
  <!-- mousedown.prevent: the note keeps the focus, and the keyboard stays open. -->
  <div
    v-if="shown"
    class="block-bar"
    role="toolbar"
    :aria-label="t('editorNote.dragHandle.options')"
    :style="{ '--_keyboard-height': `${keyboardHeight}px` }"
    @mousedown.prevent
  >
    <button type="button" class="block-bar__btn" :aria-label="t('editorNote.dragHandle.insertBelow')" @click="withBlock(insertBelow)">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></svg>
    </button>

    <span class="block-bar__separator" aria-hidden="true" />

    <button type="button" class="block-bar__btn" :disabled="!canMoveUp" :aria-label="t('editorNote.dragHandle.moveUp')" @click="move(-1)">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-160v-487L216-423l-56-57 320-320 320 320-56 57-224-224v487h-80Z"/></svg>
    </button>
    <button type="button" class="block-bar__btn" :disabled="!canMoveDown" :aria-label="t('editorNote.dragHandle.moveDown')" @click="move(1)">
      <svg class="block-bar__down" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-160v-487L216-423l-56-57 320-320 320 320-56 57-224-224v487h-80Z"/></svg>
    </button>

    <span class="block-bar__separator" aria-hidden="true" />

    <button type="button" class="block-bar__btn" :aria-label="t('editorNote.dragHandle.duplicate')" @click="withBlock(duplicateBlock)">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Z"/></svg>
    </button>
    <button type="button" class="block-bar__btn" :aria-label="t('common.delete')" @click="withBlock(deleteBlock)">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360Z"/></svg>
    </button>
  </div>
</template>

<style scoped>
/* Over the page and its bars (25), under the menus that open in the page (30 and up). */
.block-bar {
  position: fixed;
  bottom: calc(8px + max(var(--_keyboard-height), env(safe-area-inset-bottom)));
  left: 50%;
  z-index: 29;
  display: flex;
  align-items: center;
  padding: 2px;
  transform: translateX(-50%);
  border-radius: var(--toolbar-radius);
  background: var(--toolbar-background);
  box-shadow: var(--toolbar-shadow);
  user-select: none;
}

.block-bar__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--toolbar-button-text-color);
  cursor: pointer;
}

.block-bar__btn:active {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

.block-bar__btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.block-bar__btn svg {
  width: 20px;
  height: 20px;
}

.block-bar__down {
  transform: scaleY(-1);
}

.block-bar__separator {
  width: 1px;
  height: 22px;
  margin: 0 4px;
  background: var(--toolbar-separator-color);
  opacity: 0.35;
}
</style>
