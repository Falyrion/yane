<script setup>
// -----------------------------------------------------------------------
// EditorBlockMath
//
// NodeView for the `blockMath` node, replacing the extension's default render
// with a click-to-edit block:
//
//   - normal state: just the KaTeX preview, centered;
//   - selected (clicked, or arrowed onto, but not dragged): a LaTeX source
//     <textarea> appears below the preview and is focused. Typing updates the
//     preview live; the value is committed to the node's `latex` attribute on
//     blur (one undo step per edit rather than one per keystroke). A small
//     caption under it links to KaTeX's list of supported functions.
//
// The source lives in the document (`attrs.latex`), so the note JSON always
// reflects what's shown. The <textarea> is contenteditable="false" and stops its
// own events so ProseMirror never treats it as content or acts on its keys.
// -----------------------------------------------------------------------

import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { Selection } from '@tiptap/pm/state'
import katex from 'katex'
import { isTauri } from '@/shared/platform'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const previewEl = ref(null)
const sourceEl = ref(null)

// Local draft of the LaTeX. The preview renders from this for immediate feedback
// while typing; it's committed to the node attribute on blur.
const draft = ref(props.node.attrs.latex || '')

const katexOptions = props.extension.options.katexOptions || {}

function renderPreview(value) {
  const el = previewEl.value

  if (!el) return

  const latex = (value || '').trim()

  if (!latex) {
    // Empty equation: show a hint so the block isn't invisible.
    el.classList.add('is-empty')
    el.textContent = t('editorNote.math.empty')
    return
  }

  el.classList.remove('is-empty')

  // throwOnError:false renders invalid LaTeX as a red error string in place
  // rather than throwing and breaking the editor view.
  katex.render(latex, el, { displayMode: true, throwOnError: false, ...katexOptions })
}

// Grow the textarea to fit multi-line LaTeX so it's fully visible.
function autosize() {
  const el = sourceEl.value

  if (!el) return

  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

onMounted(() => renderPreview(draft.value))

// External `latex` changes (undo, note switch, setContent) re-sync the draft +
// preview, but never while the user is typing in the source.
watch(
  () => props.node.attrs.latex,
  (latex) => {
    if (document.activeElement === sourceEl.value) return
    draft.value = latex || ''
    renderPreview(draft.value)
  },
)

// Whether the source field is open. It opens when the block is selected by a click
// or the arrow keys, but not when it's selected because it's being dragged: the drag
// handle selects it as the drag starts and the drop selects it where it lands (see
// drag-blocks/DragSelection.ts). A click on the block opens it then.
const editing = ref(false)

function startEditing() {
  editing.value = true
  nextTick(() => {
    autosize()
    const el = sourceEl.value
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  })
}

// Immediate, since a moved block gets a new node view that may start out selected.
watch(
  () => props.selected,
  (isSelected) => {
    if (!isSelected) {
      editing.value = false
      return
    }
    if (props.editor.storage.dragSelection?.selectedByDrag) return
    startEditing()
  },
  { immediate: true },
)

// A click on a block that's selected but closed (just dragged) opens the source.
// Clicks in the source field itself stop before they get here.
function onBlockClick() {
  if (props.selected && !editing.value) startEditing()
}

// A drag that starts while the source is open closes it. The source was already
// committed: pressing the drag handle took the focus from it.
function onTransaction() {
  if (editing.value && props.editor.view.dragging) editing.value = false
}
onMounted(() => props.editor.on('transaction', onTransaction))
onBeforeUnmount(() => props.editor.off('transaction', onTransaction))

function onInput(event) {
  draft.value = event.target.value
  renderPreview(draft.value)
  autosize()
}

// The caption's "Learn more" link: KaTeX's list of supported functions. In the
// desktop app it opens in the default browser (a plain link would navigate the app's
// own window away); in the browser build, in a new tab.
const KATEX_DOCS_URL = 'https://katex.org/docs/supported.html'

async function openKatexDocs() {
  if (!isTauri()) {
    window.open(KATEX_DOCS_URL, '_blank', 'noopener')
    return
  }
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(KATEX_DOCS_URL)
  } catch (err) {
    console.error('[math] failed to open the KaTeX docs:', err)
  }
}

function commit() {
  if (draft.value !== (props.node.attrs.latex || '')) {
    props.updateAttributes({ latex: draft.value })
  }
}

function onKeydown(event) {
  // Keep the source's keys away from the editor (Backspace would delete the
  // node, arrows would move the node selection, etc.).
  event.stopPropagation()

  if (event.key === 'Escape') {
    event.preventDefault()
    commit()
    // Drop the caret just after the block and hand focus back to the editor.
    // Done through the raw view (not a TipTap chain) so view.focus() reliably
    // moves DOM focus off the textarea and back onto the editable element.
    const view = props.editor.view
    const pos = typeof props.getPos === 'function' ? props.getPos() : null

    // Blur the source now, then move the caret just after the block and refocus
    // the editor on the next macrotask. Doing it inline lets the textarea's own
    // hide/blur bounce focus to <body>; deferring lands it on the editor after
    // that settles.
    sourceEl.value?.blur()

    setTimeout(() => {
      if (pos != null) {
        const target = Math.min(pos + props.node.nodeSize, view.state.doc.content.size)
        view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(target))))
      }
      view.focus()
    }, 0)
  }
}
</script>

<template>
  <NodeViewWrapper
    class="math-block"
    :class="{ 'is-editing': editing }"
    data-type="math-block"
    @click="onBlockClick"
  >
    <!-- data-drag-handle-anchor: the block handle lines up with the formula. -->
    <div ref="previewEl" class="math-block__preview" contenteditable="false" data-drag-handle-anchor />

    <textarea
      ref="sourceEl"
      class="math-block__source"
      contenteditable="false"
      spellcheck="false"
      :aria-label="t('editorNote.math.sourceLabel')"
      :placeholder="t('editorNote.math.placeholder')"
      :value="draft"
      @input="onInput"
      @keydown="onKeydown"
      @blur="commit"
      @mousedown.stop
      @click.stop
      @paste.stop
      @copy.stop
      @cut.stop
    />

    <!-- Caption under the source, shown with it. The link's mousedown is cancelled
         so the source keeps focus and the block stays selected (ProseMirror would
         otherwise move the selection and hide this before the click lands). -->
    <p class="math-block__hint" contenteditable="false">
      {{ t('editorNote.math.hint') }}
      <a :href="KATEX_DOCS_URL" @mousedown.prevent.stop @click.prevent.stop="openKatexDocs">
        {{ t('editorNote.math.learnMore') }}
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/></svg>
      </a>
    </p>
    
  </NodeViewWrapper>
</template>
