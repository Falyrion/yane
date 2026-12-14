<script setup lang="ts">
// -----------------------------------------------------------------------
// EditorPdfBlock
//
// NodeView for the `pdfBlock` node: a row with a PDF icon and the block's name,
// styled like a page reference. Clicking anywhere on it opens the PDF in the system's viewer. While the
// pointer is over the block, a pencil button shows on the right; it turns the name
// into a text field and focuses it. The name is saved on Enter or when the field
// loses focus, and Escape puts the old name back. It's only the block's label, so
// renaming never touches the file on disk.
//
// The wrapper is contenteditable=false and swallows mousedown, so a click opens the
// PDF instead of also making a ProseMirror node selection. Tiptap's node view lets
// events on the input and the button through to them instead of ProseMirror, so
// typing in the name never edits the note around it.
// -----------------------------------------------------------------------

import { computed, nextTick, ref, watch } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { openPdf } from '@/features/media'
import { isTauri } from '@/shared/platform'
import { currentPageUuid } from '../page-context/PageContext'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const src = computed(() => (typeof props.node.attrs.src === 'string' ? props.node.attrs.src : ''))
const name = computed(() => (typeof props.node.attrs.name === 'string' ? props.node.attrs.name : ''))

// ---------------------------------------------------------------------------
// Name
// ---------------------------------------------------------------------------

const nameDraft = ref(name.value)
watch(name, (value) => {
  nameDraft.value = value
})

const nameInput = ref<HTMLInputElement | null>(null)

// True while the name is being edited. Otherwise the field is read-only and lets
// clicks through to the block, which opens the PDF.
const editing = ref(false)

async function startEditing() {
  editing.value = true
  await nextTick()
  const input = nameInput.value
  if (!input) return
  // Caret at the end of the name, nothing selected.
  input.focus()
  const end = input.value.length
  input.setSelectionRange(end, end)
}

function commitName() {
  editing.value = false
  const value = nameDraft.value.trim()
  nameDraft.value = value
  // The name is saved when the field loses focus, which also happens while the editor
  // tears down (leaving the page), when there's no document left to write it to.
  if (value === name.value || props.editor.isDestroyed) return
  props.updateAttributes({ name: value })
}

function onNameKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    ;(event.target as HTMLInputElement).blur()
  } else if (event.key === 'Escape') {
    nameDraft.value = name.value
    ;(event.target as HTMLInputElement).blur()
  }
}

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

// Whether the name was being edited when the current click started. A press on the
// block next to the field ends the editing (the field loses focus), and that click
// must only finish the rename, not also open the PDF.
let pressedWhileEditing = false

function onMousedown() {
  pressedWhileEditing = editing.value
}

function onClick() {
  if (pressedWhileEditing || editing.value) return
  void open()
}

async function open() {
  const pageUuid = currentPageUuid(props.editor)
  if (!src.value || !pageUuid) return
  try {
    await openPdf(src.value, pageUuid)
  } catch (err) {
    console.error('[pdf] couldn\'t open a PDF:', err)
    if (!isTauri()) return
    const { message } = await import('@tauri-apps/plugin-dialog')
    await message(t('editorNote.pdf.openFailed'), {
      title: t('editorNote.pdf.openTitle'),
      kind: 'error',
    })
  }
}
</script>

<template>
  <NodeViewWrapper
    class="pdf-block"
    :class="{ 'is-editing': editing }"
    data-type="pdf-block"
    data-drag-handle-anchor
    contenteditable="false"
    @mousedown.stop="onMousedown"
    @click="onClick"
  >

    <span class="pdf-block__icon">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" fill="currentColor" aria-hidden="true"><path d="M240 112L128 112C119.2 112 112 119.2 112 128L112 512C112 520.8 119.2 528 128 528L208 528L208 576L128 576C92.7 576 64 547.3 64 512L64 128C64 92.7 92.7 64 128 64L261.5 64C278.5 64 294.8 70.7 306.8 82.7L429.3 205.3C441.3 217.3 448 233.6 448 250.6L448 400.1L400 400.1L400 272.1L312 272.1C272.2 272.1 240 239.9 240 200.1L240 112.1zM380.1 224L288 131.9L288 200C288 213.3 298.7 224 312 224L380.1 224zM272 444L304 444C337.1 444 364 470.9 364 504C364 537.1 337.1 564 304 564L292 564L292 592C292 603 283 612 272 612C261 612 252 603 252 592L252 464C252 453 261 444 272 444zM304 524C315 524 324 515 324 504C324 493 315 484 304 484L292 484L292 524L304 524zM400 444L432 444C460.7 444 484 467.3 484 496L484 560C484 588.7 460.7 612 432 612L400 612C389 612 380 603 380 592L380 464C380 453 389 444 400 444zM432 572C438.6 572 444 566.6 444 560L444 496C444 489.4 438.6 484 432 484L420 484L420 572L432 572zM508 464C508 453 517 444 528 444L576 444C587 444 596 453 596 464C596 475 587 484 576 484L548 484L548 508L576 508C587 508 596 517 596 528C596 539 587 548 576 548L548 548L548 592C548 603 539 612 528 612C517 612 508 603 508 592L508 464z"/></svg>
    </span>
    
    <input
      ref="nameInput"
      v-model="nameDraft"
      class="pdf-block__name"
      type="text"
      :placeholder="t('editorNote.pdf.untitled')"
      :aria-label="t('editorNote.pdf.nameLabel')"
      spellcheck="false"
      :readonly="!editing"
      :tabindex="editing ? 0 : -1"
      @blur="commitName"
      @keydown="onNameKeydown"
    />

    <button type="button" class="pdf-block__edit" :title="t('editorNote.pdf.rename')" :aria-label="t('editorNote.pdf.renameLabel')" @click.stop="startEditing">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5,19H6.43L16.2,9.23L14.78,7.8L5,17.58V19ZM3,21V16.75L16.2,3.57q0.3-0.28 0.66-0.43T17.63,3q0.4,0 0.78,0.15T19.05,3.6L20.43,5q0.3,0.27 0.44,0.65T21,6.4q0,0.4-0.14,0.76T20.43,7.82L7.25,21H3ZM19,6.4L17.6,5L19,6.4ZM15.48,8.52L14.78,7.8L16.2,9.23l-0.72-0.7Z"/></svg>
    </button>

  </NodeViewWrapper>
</template>

<style scoped>
/* Styled like a page reference (EditorPageReference): a borderless row with the
   icon and an underlined name that gets a soft highlight on hover. */
.pdf-block {
  display: flex;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
  padding: 6px 2px;
  border-radius: var(--radius-md);
  color: var(--note-pdf-block-text-color);
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.pdf-block:not(.is-editing):hover {
  background: var(--control-background-hover);
}

.pdf-block.is-editing {
  cursor: default;
}

.pdf-block__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
}

.pdf-block__icon svg {
  width: 18px;
  height: 18px;
}

.pdf-block__name {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 1em;
  font-weight: 500;
  line-height: inherit;
  text-overflow: ellipsis;
  text-decoration: underline;
  text-underline-offset: 2px;
  /* Not editing: clicks pass through to the block, which opens the PDF. */
  pointer-events: none;
  user-select: none;
}

/* While renaming it reads as a plain text field. */
.pdf-block.is-editing .pdf-block__name {
  text-decoration: none;
  pointer-events: auto;
  user-select: text;
}

.pdf-block__name::placeholder {
  color: var(--note-pdf-block-name-placeholder-text-color);
}

/* A bare pencil icon, hidden until the pointer is over the block. It keeps its
   space, so the name's width doesn't jump. Also shown while it has keyboard focus. */
.pdf-block__edit {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  margin-right: 4px;
  padding: 1px; /* 20px tall, so the row stays as tall as a page reference */
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.pdf-block:hover .pdf-block__edit,
.pdf-block__edit:focus-visible {
  opacity: 0.7;
  pointer-events: auto;
}

.pdf-block .pdf-block__edit:hover {
  opacity: 1;
}

.pdf-block__edit svg {
  width: 18px;
  height: 18px;
}

/* Touch screens: there is no hover to show the pencil on. */
@media (hover: none) {
  .pdf-block__edit {
    opacity: 0.7;
    pointer-events: auto;
  }
}
</style>
