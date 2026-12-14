<script setup>
// -----------------------------------------------------------------------
// EditorImage
//
// The NodeView for the `image` node. The node's `src` attribute holds our
// stored file name (`<imgUuid>.<ext>`) (not something the WebView can load
// directly) so on mount we resolve it to an asset URL via the Tauri asset
// protocol (resolveImageSrc), rebuilding the path from the owning page. External
// srcs (http(s), data:, blob:) pass through unchanged, so pasted web images still
// render.
//
// Resolution is async, which is exactly why the base @tiptap/extension-image
// (a plain synchronous <img src>) isn't enough on its own and this node view
// exists. While it resolves we show a light placeholder; a src that fails to
// load (missing file, dead link) flips to an "Image not found" state.
//
// Phase 2 adds:
//   - drag-to-resize handles on the left/right edges that write `width` (px);
//   - a horizontal toolbar shown on hover or while the image is selected,
//     overlaid at the image's top-right corner, with left/center/right
//     alignment, caption, and delete.
//
// `data-drag-handle` makes the image itself a drag source (on top of the
// left-gutter block handle). The handles/toolbar stop their own mouse events
// so dragging a handle or clicking the toolbar never starts a node drag or
// moves the selection off the image.
// -----------------------------------------------------------------------

import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { resolveImageSrc } from '@/features/media'
import { currentPageUuid } from '../page-context/PageContext'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

// The image file lives in the owning page's images/ dir. A node view only ever
// renders inside the page it belongs to, so the editor's current page is that page.
const pageUuid = currentPageUuid(props.editor) ?? ''

// Smallest width a drag can shrink an image to (px).
const MIN_WIDTH = 60

// The URL actually handed to <img>. Empty until the ref resolves.
const displaySrc = ref('')
// 'loading' until the <img> fires load/error; 'ready' once painted; 'error' for
// a missing file / dead link (or an empty src).
const status = ref('loading')

const wrapperEl = ref(null)
const imgEl = ref(null)

// Live width during a drag. Mirrors node.attrs.width but updates on every
// mousemove so the resize is smooth; the final value is committed to the node
// attribute on mouseup (one history entry per resize, not one per pixel).
const liveWidth = ref(props.node.attrs.width)
watch(() => props.node.attrs.width, (w) => (liveWidth.value = w))

const align = computed(() => props.node.attrs.align || 'left')
const frameStyle = computed(() => (liveWidth.value ? { width: `${liveWidth.value}px` } : {}))

async function resolve() {
  status.value = 'loading'
  const src = props.node.attrs.src
  if (!src) {
    status.value = 'error'
    return
  }
  try {
    displaySrc.value = await resolveImageSrc(src, pageUuid)
  } catch {
    status.value = 'error'
  }
}

onMounted(resolve)
// Re-resolve if the src attribute changes (e.g. the node is replaced in place).
watch(() => props.node.attrs.src, resolve)

function onLoad() {
  status.value = 'ready'
  // The image's rendered width sets the caption's wrap width; now that it's known
  // (natural-size images only settle their frame width on load), re-fit the caption.
  nextTick(autoGrowCaption)
}

function onError() {
  status.value = 'error'
}

// ---------------------------------------------------------------------------
// Drag-to-resize
// ---------------------------------------------------------------------------
let removeDragListeners = null

function startResize(side, event) {
  if (event.button !== 0) return
  event.stopPropagation()

  const startX = event.clientX
  const startWidth = imgEl.value?.getBoundingClientRect().width ?? MIN_WIDTH
  // Never grow past the available content width (the flex container spans it).
  const maxWidth = wrapperEl.value?.$el?.clientWidth ?? wrapperEl.value?.clientWidth ?? startWidth

  const onMove = (e) => {
    const dx = e.clientX - startX
    // The right handle grows with rightward motion; the left handle mirrors it.
    const next = side === 'right' ? startWidth + dx : startWidth - dx
    liveWidth.value = Math.round(Math.max(MIN_WIDTH, Math.min(next, maxWidth)))
  }

  const onUp = () => {
    cleanup()
    // Commit the final width as a single attribute update.
    props.updateAttributes({ width: liveWidth.value })
  }

  const cleanup = () => {
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerup', onUp)
    document.removeEventListener('pointercancel', onUp)
    removeDragListeners = null
  }
  removeDragListeners = cleanup

  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onUp)
  document.addEventListener('pointercancel', onUp)
}

onBeforeUnmount(() => removeDragListeners?.())

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------
// The toolbar is overlaid inside the image near its top-right corner. It shows
// while the pointer is over the image, while the image is selected as a node
// (arrow keys or the drag handle), and while one of its buttons has focus, so
// it can be reached and used from the keyboard too.
const hovered = ref(false)
const toolbarFocused = ref(false)
const showToolbar = computed(
  () => (hovered.value || props.selected || toolbarFocused.value) && status.value !== 'error',
)

function setAlign(value) {
  props.updateAttributes({ align: value })
}

function remove() {
  props.deleteNode()
  props.editor.commands.focus()
}

// ---------------------------------------------------------------------------
// Caption (the `title` attribute)
// ---------------------------------------------------------------------------
// The caption line under the image is the node's `title` attribute rendered as
// an editable single-line field. It's only shown when the title is non-empty
// (per the spec) or while the caption itself is being edited. So the toolbar's
// caption button can reveal + focus it to add a title, and it disappears again
// if you leave it empty.
//
// We edit a local draft and commit to the attribute on blur (not on every
// keystroke): committing live would dispatch a transaction per key, re-render
// this node view, and yank the caret out of the field. The field is an <input>
// marked contenteditable="false" and stops its own events, so ProseMirror
// leaves it alone (no stray Backspace deleting the image, no mutation fights).
const captionInputEl = ref(null)
const captionFocused = ref(false)
const titleDraft = ref(props.node.attrs.title || '')

// Keep the draft in sync with external attribute changes, but never clobber what
// the user is actively typing.
watch(
  () => props.node.attrs.title,
  (title) => {
    if (!captionFocused.value) {
      titleDraft.value = title || ''
      nextTick(autoGrowCaption)
    }
  },
)

const showCaption = computed(() => Boolean(props.node.attrs.title) || captionFocused.value)

// Grow the caption <textarea> to fit its wrapped content, so a long caption is
// shown in full over as many lines as it needs rather than scrolling in a fixed
// box. Re-run whenever the text or the wrap width (image width) changes.
function autoGrowCaption() {
  const el = captionInputEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

// Re-fit when the image is resized (narrower image → caption wraps to more
// lines) and when the caption first appears.
watch(liveWidth, () => nextTick(autoGrowCaption))
watch(showCaption, (visible) => {
  if (visible) nextTick(autoGrowCaption)
})
onMounted(() => {
  if (showCaption.value) nextTick(autoGrowCaption)
})

function onCaptionInput(event) {
  titleDraft.value = event.target.value
  autoGrowCaption()
}

function onCaptionKeydown(event) {
  // Never let the caption's keys reach the editor (Backspace would delete the
  // image, arrows would move the node selection, etc.).
  event.stopPropagation()
  if (event.key === 'Enter' || event.key === 'Escape') {
    event.preventDefault()
    captionInputEl.value?.blur()
  }
}

function onCaptionBlur() {
  captionFocused.value = false
  const value = titleDraft.value.trim()
  if (value !== (props.node.attrs.title || '')) {
    // Empty commits as null so the caption line hides and the attribute stays clean.
    props.updateAttributes({ title: value || null })
  }
}

// Toolbar button: reveal the caption line (if hidden) and drop the caret into it.
async function focusCaption() {
  captionFocused.value = true
  await nextTick()
  captionInputEl.value?.focus()
  autoGrowCaption()
}

// Material-Symbols path data (viewBox "0 -960 960 960").
const ALIGN_BUTTONS = [
  {
    value: 'left',
    label: 'editorNote.image.alignLeft',
    path: 'M120-120v-80h720v80H120Zm0-160v-80h480v80H120Zm0-160v-80h720v80H120Zm0-160v-80h480v80H120Zm0-160v-80h720v80H120Z',
  },
  {
    value: 'center',
    label: 'editorNote.image.alignCenter',
    path: 'M120-120v-80h720v80H120Zm160-160v-80h400v80H280ZM120-440v-80h720v80H120Zm160-160v-80h400v80H280ZM120-760v-80h720v80H120Z',
  },
  {
    value: 'right',
    label: 'editorNote.image.alignRight',
    path: 'M120-760v-80h720v80H120Zm240 160v-80h480v80H360ZM120-440v-80h720v80H120Zm240 160v-80h480v80H360ZM120-120v-80h720v80H120Z',
  },
]
</script>

<template>
  <NodeViewWrapper
    ref="wrapperEl"
    class="tiptap-image"
    :class="{ 'is-loading': status === 'loading', 'is-error': status === 'error' }"
    :data-align="align"
    data-drag-handle
  >
    <div
      class="tiptap-image__frame"
      :style="frameStyle"
      @mouseenter="hovered = true"
      @mouseleave="hovered = false"
    >
      <img
        v-show="status !== 'error'"
        ref="imgEl"
        :src="displaySrc"
        :alt="node.attrs.alt || ''"
        :title="node.attrs.title || ''"
        draggable="false"
        @load="onLoad"
        @error="onError"
      />

      <div v-if="status === 'error'" class="tiptap-image__broken" contenteditable="false">
        <svg viewBox="0 -960 960 960" width="22" height="22" aria-hidden="true">
          <path
            fill="currentColor"
            d="m840-234-80-80v-446H314l-80-80h526q33 0 56.5 23.5T840-760v526ZM792-56l-64-64H200q-33 0-56.5-23.5T120-200v-528l-64-64 56-56 736 736-56 56ZM240-280l120-160 90 120 33-44-283-283v447h447l-80-80H240Zm297-257ZM424-424Z"
          />
        </svg>
        <span>{{ t('editorNote.image.notFound') }}</span>
      </div>
      
      <!-- Resize handles: shown on hover, hidden on the broken state (nothing
           to resize). The mousedown that follows a pointerdown is stopped, so a
           handle starts no node drag or text selection. -->
      <template v-if="status !== 'error'">
        <span
          class="tiptap-image__handle tiptap-image__handle--left"
          contenteditable="false"
          @pointerdown="startResize('left', $event)"
          @mousedown.prevent.stop
        />
        <span
          class="tiptap-image__handle tiptap-image__handle--right"
          contenteditable="false"
          @pointerdown="startResize('right', $event)"
          @mousedown.prevent.stop
        />
      </template>

      <!-- Toolbar: alignment + caption + delete, overlaid at the image's
           top-right corner (see showToolbar). mousedown is prevented so clicking a
           button doesn't move the editor selection or blur the caption. -->
      <div
        v-if="showToolbar"
        class="tiptap-image__toolbar"
        contenteditable="false"
        role="toolbar"
        :aria-label="t('editorNote.image.label')"
        @focusin="toolbarFocused = true"
        @focusout="toolbarFocused = false"
      >
        <button
          v-for="btn in ALIGN_BUTTONS"
          :key="btn.value"
          type="button"
          class="tiptap-image__btn"
          :class="{ 'is-active': align === btn.value }"
          :title="t(btn.label)"
          :aria-label="t(btn.label)"
          @mousedown.prevent
          @click="setAlign(btn.value)"
        >
          <svg viewBox="0 -960 960 960" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" :d="btn.path" />
          </svg>
        </button>

        <span class="tiptap-image__sep" aria-hidden="true" />

        <button
          type="button"
          class="tiptap-image__btn"
          :class="{ 'is-active': Boolean(node.attrs.title) }"
          :title="t('editorNote.image.caption')"
          :aria-label="t('editorNote.image.caption')"
          @mousedown.prevent
          @click="focusCaption"
        >
          <svg viewBox="0 -960 960 960" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="M240-320h320v-80H240v80Zm400 0h80v-80h-80v80ZM240-480h80v-80h-80v80Zm160 0h320v-80H400v80ZM160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-480H160v480Zm0 0v-480 480Z" />
          </svg>
        </button>

        <span class="tiptap-image__sep" aria-hidden="true" />

        <button
          type="button"
          class="tiptap-image__btn tiptap-image__btn--danger"
          :title="t('editorNote.image.delete')"
          :aria-label="t('editorNote.image.delete')"
          @mousedown.prevent
          @click="remove"
        >
          <svg viewBox="0 -960 960 960" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z" />
          </svg>
        </button>

      </div>

      <!-- Caption line = the `title` attribute. Shown only when there's a title
           or while it's being edited. A <textarea> (not <input>) so a long
           caption wraps and the field auto-grows to show it in full; its text
           alignment follows the image's block alignment. Marked
           contenteditable="false" and stops its own events so ProseMirror never
           treats it as document content or acts on its keystrokes. -->
      <textarea
        v-if="showCaption && status !== 'error'"
        ref="captionInputEl"
        class="tiptap-image__caption"
        contenteditable="false"
        rows="1"
        :placeholder="t('editorNote.image.captionPlaceholder')"
        :style="{ textAlign: align }"
        :value="titleDraft"
        @input.stop="onCaptionInput"
        @beforeinput.stop
        @keydown="onCaptionKeydown"
        @focus="captionFocused = true"
        @blur="onCaptionBlur"
        @mousedown.stop
        @click.stop
        @paste.stop
        @copy.stop
        @cut.stop
        @dragstart.stop
        @drop.stop
      />
    </div>
  </NodeViewWrapper>
</template>
