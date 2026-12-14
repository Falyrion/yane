<script setup lang="ts">

// -----------------------------------------------------------------------
// EditorHtmlBlock
//
// NodeView for the `htmlBlock` node: a user's own HTML file, rendered in a sandboxed
// iframe with its scripts running.
//
// States:
//   - empty: no file yet (just inserted from the slash menu). Shows what the block is,
//     a warning that the file's scripts will run, and a button that picks the file;
//   - loading: the file is being read;
//   - ready: the iframe, at the node's `height`, with a toolbar (reload) shown on
//     hover or while the block is selected, and a handle on the bottom edge that
//     drags the height;
//   - missing: the file couldn't be read. The same box as the empty state, saying so,
//     with the button to pick a file again.
//
// The file is read fresh every time the block mounts or Reload is pressed, and given
// to the iframe as `srcdoc`. The iframe gets `sandbox` without `allow-same-origin`, so
// its document has an opaque origin: its scripts run but can't reach this page, the
// app's storage or Tauri's commands (Tauri refuses calls from a `null` origin).
//
// The wrapper is contenteditable=false. Buttons and the resize handle prevent their
// mousedown, so ProseMirror doesn't also move the selection. Nothing is marked as the
// block handle's anchor, so the handle stays at the block's top, as for an image.
// -----------------------------------------------------------------------

import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { useI18n } from 'vue-i18n'
import { HTML_ACCEPT, isHtmlFile, isStoredHtmlRef, readHtml, saveHtml } from '@/features/media'
import { isTauri } from '@/shared/platform'
import { currentPageUuid } from '../page-context/PageContext'
import { HTML_BLOCK_MIN_HEIGHT, htmlBlockHeight } from './height'

// Scripts, forms and alert/confirm/prompt work. No `allow-same-origin`: see above.
const SANDBOX = 'allow-scripts allow-forms allow-modals'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

// The file lives in the owning page's html/ dir. A node view only ever renders inside
// the page it belongs to, so the editor's current page is that page.
const pageUuid = currentPageUuid(props.editor) ?? ''

const src = computed(() => {
  const value = props.node.attrs.src
  return typeof value === 'string' && value ? value : null
})

// Set once the node view is gone, so a file picked after the block was deleted (or
// the page left) isn't written into a node that no longer exists.
let unmounted = false

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

type Status = 'empty' | 'loading' | 'ready' | 'missing'
const status = ref<Status>(src.value ? 'loading' : 'empty')
const html = ref('')

// A new key makes a new iframe, so Reload runs the scripts again even when the file
// hasn't changed (the same srcdoc wouldn't reload the frame).
const frameKey = ref(0)

// Only the latest load may set the state, when loads overlap.
let loadId = 0

async function load() {
  const id = ++loadId
  const current = src.value
  if (!current) {
    status.value = 'empty'
    html.value = ''
    return
  }
  // A reload keeps the current frame until the new text is in.
  if (status.value !== 'ready') status.value = 'loading'
  try {
    // A stored file is read from disk. In browser dev a picked file is only a blob
    // URL, which a reload of the app has already let go of (then it reads as missing).
    const text = isStoredHtmlRef(current) ? await readHtml(current, pageUuid) : await (await fetch(current)).text()
    if (id !== loadId) return
    html.value = text
    frameKey.value++
    status.value = 'ready'
  } catch (error) {
    if (id !== loadId) return
    console.error('[html] couldn\'t read an HTML file:', error)
    status.value = 'missing'
  }
}

watch(src, () => void load(), { immediate: true })

// ---------------------------------------------------------------------------
// Picking a file
// ---------------------------------------------------------------------------

function pickFile() {
  if (!pageUuid) return
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = HTML_ACCEPT
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void useFile(file)
  })
  input.click()
}

// Copies the file into the page and points the block at the copy. Picking again after
// a file went missing works the same way: the old reference is only replaced in the
// node, so undo can still bring it back.
async function useFile(file: File) {
  if (!isHtmlFile(file)) {
    await showError(t('editorNote.html.notHtml'))
    return
  }
  try {
    const name = await saveHtml(file, pageUuid)
    if (unmounted || props.editor.isDestroyed) return
    props.updateAttributes({ src: name })
  } catch (error) {
    console.error('[html] couldn\'t copy an HTML file into the page:', error)
    await showError(t('editorNote.html.saveFailed'))
  }
}

async function showError(text: string) {
  if (!isTauri()) {
    console.warn(`[html] ${text}`)
    return
  }
  const { message } = await import('@tauri-apps/plugin-dialog')
  await message(text, { title: t('editorNote.html.title'), kind: 'error' })
}

// ---------------------------------------------------------------------------
// Drag-to-resize (height)
// ---------------------------------------------------------------------------
// The height follows the pointer while dragging and is written to the node once, on
// release, so a resize is one undo step. The handle captures the pointer, and the
// iframe ignores the pointer while resizing, so moving over the frame never loses
// the drag to the page inside it.

const liveHeight = ref(htmlBlockHeight(props.node.attrs.height))
const resizing = ref(false)

watch(
  () => props.node.attrs.height,
  (height) => {
    if (!resizing.value) liveHeight.value = htmlBlockHeight(height)
  },
)

let stopResize: (() => void) | null = null

function startResize(event: PointerEvent) {
  event.preventDefault()
  event.stopPropagation()

  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  const startY = event.clientY
  const startHeight = liveHeight.value
  resizing.value = true

  const onMove = (e: PointerEvent) => {
    liveHeight.value = Math.max(HTML_BLOCK_MIN_HEIGHT, Math.round(startHeight + e.clientY - startY))
  }

  const cleanup = () => {
    handle.removeEventListener('pointermove', onMove)
    handle.removeEventListener('pointerup', onUp)
    handle.removeEventListener('pointercancel', onUp)
    resizing.value = false
    stopResize = null
  }

  const onUp = () => {
    cleanup()
    if (unmounted || props.editor.isDestroyed) return
    if (liveHeight.value !== htmlBlockHeight(props.node.attrs.height)) {
      props.updateAttributes({ height: liveHeight.value })
    }
  }

  stopResize = cleanup
  handle.addEventListener('pointermove', onMove)
  handle.addEventListener('pointerup', onUp)
  handle.addEventListener('pointercancel', onUp)
}

onBeforeUnmount(() => {
  unmounted = true
  stopResize?.()
})
</script>

<template>
  <NodeViewWrapper
    class="html-block"
    :class="{ 'is-selected': selected, 'is-resizing': resizing }"
    data-type="html-block"
    contenteditable="false"
  >
    <!-- No file yet, or it can't be read: what the block is, the warning, and the
         button that picks a file. -->
    <div v-if="status === 'empty' || status === 'missing'" class="html-block__empty">

      <div class="html-block__text">
        <p class="html-block__title">
          {{ status === 'missing' ? t('editorNote.html.missing') : t('editorNote.html.title') }}
        </p>

        <p class="html-block__hint">{{ t('editorNote.html.info') }}</p>

        <p class="html-block__hint">{{ t('editorNote.html.warning') }}</p>
      
      </div>

      <button
        v-if="editor.isEditable"
        type="button"
        class="html-block__select"
        @mousedown.prevent
        @click="pickFile"
      >
        {{ t('editorNote.html.selectFile') }}
      </button>
    </div>

    <!-- The file, at the block's height. -->
    <div v-else class="html-block__frame" :style="{ height: `${liveHeight}px` }">
      <iframe
        v-if="status === 'ready'"
        :key="frameKey"
        class="html-block__iframe"
        :sandbox="SANDBOX"
        :srcdoc="html"
        :title="t('editorNote.html.label')"
        referrerpolicy="no-referrer"
      />

      <div
        v-if="status === 'ready' && editor.isEditable"
        class="html-block__toolbar"
        role="toolbar"
        :aria-label="t('editorNote.html.label')"
      >
        <!-- Button reload -->
        <button type="button" class="html-block__btn" :title="t('editorNote.html.reload')" :aria-label="t('editorNote.html.reload')" @mousedown.prevent @click="load">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12,20q-3.35,0-5.68-2.32T4,12T6.33,6.32T12,4q1.73,0 3.3,0.71Q16.88,5.43 18,6.75V4h2v7H13V9h4.2q-0.8-1.4-2.19-2.2T12,6Q9.5,6 7.75,7.75T6,12t1.75,4.25T12,18q1.93,0 3.48-1.1T17.65,14h2.1q-0.7,2.65-2.85,4.32T12,20Z" /></svg>
        </button>
      </div>

      <span
        v-if="status === 'ready' && editor.isEditable"
        class="html-block__handle"
        :title="t('editorNote.html.resize')"
        @pointerdown="startResize"
        @mousedown.prevent
      />
    </div>
  </NodeViewWrapper>
</template>

<style scoped>
.html-block {
  position: relative;
  border-radius: var(--note-block-radius);
}

/* No file yet, or it's missing: a framed box with the text, and the button below it. */
.html-block__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  box-sizing: border-box;
  padding: 14px 16px;
  border: var(--note-framed-block-border);
  border-radius: var(--note-block-radius);
}

.html-block__text {
  align-self: stretch;
  min-width: 0;
}

.html-block__text p {
  margin: 0;
}

.html-block__title {
  color: var(--note-html-block-title-text-color);
  font-weight: 500;
  line-height: 24px;
}

.html-block__hint {
  margin-top: 4px !important;
  color: var(--note-html-block-hint-text-color);
  font-size: 0.875em;
}

.html-block__select {
  flex: none;
  padding: 6px 12px;
  border: none;
  border-radius: var(--button-radius);
  background: var(--button-secondary-background);
  color: var(--button-secondary-text-color);
  font-family: inherit;
  font-size: 0.875em;
  cursor: pointer;
  transition-property: background-color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.html-block__select:hover {
  background: var(--button-secondary-background-hover);
}

/* The file: the frame holds the iframe at the block's height. No border or
   background of its own, so the file decides fully how the block looks. */
.html-block__frame {
  position: relative;
  border-radius: var(--note-block-radius);
}

.html-block__iframe {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  border-radius: inherit;
  background: transparent;
}

/* While resizing, the frame ignores the pointer, so the drag isn't lost to it. The
   same happens while anything is dragged over the note (see main.css). */
.html-block.is-resizing .html-block__iframe {
  pointer-events: none;
}

/* Toolbar: overlaid 10px from the frame's top-right corner, like an image's. Shown
   while the pointer is over the block, while it's selected, and while a button has
   keyboard focus. */
.html-block__toolbar {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border: var(--note-html-block-toolbar-border);
  border-radius: var(--radius-md);
  background: var(--toolbar-background);
  box-shadow: var(--toolbar-shadow);
  line-height: 0;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.html-block:hover .html-block__toolbar,
.html-block.is-selected .html-block__toolbar,
.html-block__toolbar:focus-within {
  opacity: 1;
  pointer-events: auto;
}

/* Hidden while resizing, so it doesn't follow the drag around. */
.html-block.is-resizing .html-block__toolbar {
  opacity: 0;
  pointer-events: none;
}

.html-block__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--note-html-block-toolbar-button-text-color);
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.html-block__btn:hover {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
}

/* Resize handle: a slim pill centred on the bottom edge, shown on hover and while
   dragging. */
.html-block__handle {
  position: absolute;
  bottom: -2px;
  left: 50%;
  z-index: 5;
  width: 42px;
  height: 4px;
  transform: translateX(-50%);
  border: 1px solid var(--note-html-block-resize-handle-border-color);
  border-radius: var(--radius-lg);
  background: var(--note-html-block-resize-handle-background);
  cursor: ns-resize;
  opacity: 0;
  touch-action: none;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.html-block:hover .html-block__handle,
.html-block.is-resizing .html-block__handle {
  opacity: 1;
}

/* Touch screens: there is no hover to show the tools on. */
@media (hover: none) {
  .html-block:not(.is-resizing) .html-block__toolbar {
    opacity: 1;
    pointer-events: auto;
  }

  .html-block__handle {
    opacity: 1;
  }

  /* Larger than it looks, for fingers. */
  .html-block__handle::after {
    content: '';
    position: absolute;
    inset: -14px;
  }
}
</style>
