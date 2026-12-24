<script setup>
// -----------------------------------------------------------------------
// EditorMermaidBlock
//
// NodeView for the `mermaidBlock` node, a click-to-edit diagram like the block
// equation (EditorBlockMath.vue):
//
//   - normal state: just the drawn diagram, centered;
//   - selected (clicked, or arrowed onto, but not dragged): a Mermaid source
//     <textarea> appears below the diagram and is focused. The diagram follows the
//     source as it's typed; the value is committed to the node's `code` attribute
//     on blur (one undo step per edit rather than one per keystroke). A caption
//     under it links to Mermaid's syntax reference.
//
// Drawing is asynchronous and loads Mermaid on first use (see renderMermaid.ts), so:
//   - while typing, it waits a moment after the last key before drawing again, and
//     a slow drawing that finishes after a newer one is thrown away;
//   - source with an error keeps the last diagram that worked on screen, with
//     Mermaid's message under it, so the diagram doesn't vanish on every half-typed
//     line.
//
// The source lives in the document (`attrs.code`), so the note JSON always reflects
// what's shown. The <textarea> is contenteditable="false" and stops its own events
// so ProseMirror never treats it as content or acts on its keys.
// -----------------------------------------------------------------------

import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { Selection } from '@tiptap/pm/state'
import { isTauri } from '@/shared/platform'
import { onThemeChange } from '@/shared/theme/themeTokens'
import { useI18n } from 'vue-i18n'
import { renderMermaid } from './renderMermaid'

const { t } = useI18n()

const props = defineProps(nodeViewProps)

const sourceEl = ref(null)

// Local draft of the source. The diagram is drawn from this for immediate feedback
// while typing; it's committed to the node attribute on blur.
const draft = ref(props.node.attrs.code || '')

// The last diagram that was drawn without an error, Mermaid's message for the
// current source if it has one, and whether the first drawing is still on its way.
const svg = ref('')
const error = ref('')
const loading = ref(true)

// How long typing has to pause before the diagram is drawn again.
const TYPING_DELAY_MS = 250

let timer = null
// Counts drawings, so only the newest one's result is used.
let lastDraw = 0

async function draw() {
  const thisDraw = ++lastDraw
  const code = draft.value
  const result = await renderMermaid(code).catch((err) => ({ svg: null, error: String(err) }))
  if (thisDraw !== lastDraw) return

  loading.value = false
  if (result.svg) {
    svg.value = result.svg
    error.value = ''
  } else if (!code.trim()) {
    svg.value = ''
    error.value = ''
  } else {
    // Keep the last diagram that worked.
    error.value = result.error || ''
  }
}

function scheduleDraw(delay) {
  clearTimeout(timer)
  timer = setTimeout(draw, delay)
}

// Grow the textarea to fit the source so it's fully visible.
function autosize() {
  const el = sourceEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

let stopThemeWatch = null

onMounted(() => {
  draw()
  // The diagram's colours come from the theme, so a new theme means a new drawing.
  stopThemeWatch = onThemeChange(() => scheduleDraw(0))
})

onBeforeUnmount(() => {
  clearTimeout(timer)
  stopThemeWatch?.()
  // A drawing still on its way is dropped.
  lastDraw++
})

// External `code` changes (undo, note switch, setContent) re-sync the draft and the
// diagram, but never while the user is typing in the source.
watch(
  () => props.node.attrs.code,
  (code) => {
    if (document.activeElement === sourceEl.value) return
    draft.value = code || ''
    scheduleDraw(0)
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
  autosize()
  scheduleDraw(TYPING_DELAY_MS)
}

// The caption's "Learn more" link: Mermaid's syntax reference. In the desktop app it
// opens in the default browser (a plain link would navigate the app's own window
// away); in the browser build, in a new tab.
const MERMAID_DOCS_URL = 'https://mermaid.js.org/intro/'

async function openMermaidDocs() {
  if (!isTauri()) {
    window.open(MERMAID_DOCS_URL, '_blank', 'noopener')
    return
  }
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(MERMAID_DOCS_URL)
  } catch (err) {
    console.error('[mermaid] failed to open the Mermaid docs:', err)
  }
}

function commit() {
  if (draft.value !== (props.node.attrs.code || '')) {
    props.updateAttributes({ code: draft.value })
  }
}

// One indentation step. Indentation means something in some diagram types (a
// mindmap's levels), so Tab indents rather than leaving the field.
const INDENT = '    '

function insertIndent() {
  const el = sourceEl.value
  if (!el) return
  // execCommand keeps the textarea's own undo working and fires `input`; where it
  // isn't supported, the text is put in directly.
  if (!document.execCommand('insertText', false, INDENT)) {
    el.setRangeText(INDENT, el.selectionStart, el.selectionEnd, 'end')
    onInput({ target: el })
  }
}

function onKeydown(event) {
  // Keep the source's keys away from the editor (Backspace would delete the
  // node, arrows would move the node selection, etc.).
  event.stopPropagation()

  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault()
    insertIndent()
    return
  }

  if (event.key === 'Escape') {
    event.preventDefault()
    commit()
    // Drop the caret just after the block and hand focus back to the editor, the
    // same way as the block equation (see EditorBlockMath.vue): blur the source now,
    // then move the caret and refocus the editor on the next macrotask, so the
    // textarea's own hide/blur can't bounce focus to <body>.
    const view = props.editor.view
    const pos = typeof props.getPos === 'function' ? props.getPos() : null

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
    class="mermaid-block"
    :class="{ 'is-editing': editing }"
    data-type="mermaid-block"
    @click="onBlockClick"
  >
    <!-- Nothing in the block is marked data-drag-handle-anchor, so the block handle
         stays level with the block's top rather than the middle of a tall diagram
         (see drag-blocks/handleAnchor.ts).
         The SVG comes from Mermaid with securityLevel 'strict', which sanitizes it. -->
    <div
      v-if="svg"
      class="mermaid-block__preview"
      contenteditable="false"
      v-html="svg"
    />
    <!-- Before the first drawing, and for empty source. -->
    <div
      v-else-if="loading || !error"
      class="mermaid-block__preview is-empty"
      contenteditable="false"
    >
      {{ loading ? t('editorNote.mermaid.loading') : t('editorNote.mermaid.empty') }}
    </div>

    <!-- Mermaid's message for source it couldn't read, under the last diagram that
         worked (or on its own, if none has worked yet). -->
    <p
      v-if="error"
      class="mermaid-block__error"
      contenteditable="false"
    >
      {{ error }}
    </p>

    <textarea
      ref="sourceEl"
      class="mermaid-block__source"
      contenteditable="false"
      spellcheck="false"
      :aria-label="t('editorNote.mermaid.sourceLabel')"
      :placeholder="t('editorNote.mermaid.placeholder')"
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
    <p class="mermaid-block__hint" contenteditable="false">
      {{ t('editorNote.mermaid.hint') }}
      <a :href="MERMAID_DOCS_URL" @mousedown.prevent.stop @click.prevent.stop="openMermaidDocs">
        {{ t('editorNote.mermaid.learnMore') }}
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/></svg>
      </a>
    </p>
  </NodeViewWrapper>
</template>
