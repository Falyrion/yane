<!--
Right-click menu for the note editor. Two variants, picked when it opens:

  - Nothing selected (or right-click outside the selection): Emoji, Special
    character, Paste, Paste without formatting, Select all. The caret first
    moves to where you right-clicked, so these insert there.
  - Right-click inside a selection: Copy, Cut.

Blocks with their own UI (images, whiteboards, timelines, block math, etc.) and the
controls inside blocks (inputs, buttons) get no menu. The native WebView menu is
blocked app-wide in main.ts, so they simply show nothing.

Self-contained like the other Editor* overlays: it takes the `editor` prop (null
on first render, since useEditor's ref starts empty) and listens on its DOM.
Styled like the app's other menus (FileTreeContextMenu.vue, NoteMenu.vue): the
shared --menu-* theme tokens.
-->

<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import { TextSelection } from '@tiptap/pm/state'
import { OPEN_EMOJI_PICKER, OPEN_SPECIAL_CHARACTERS } from '../../events'
import { useI18n } from 'vue-i18n'
import { isTouchEvent } from '@/shared/screen'

const { t } = useI18n()

const props = defineProps<{ editor?: Editor | null }>()

type Variant = 'insert' | 'selection'

const open = ref(false)
const variant = ref<Variant>('insert')
const pos = ref({ top: 0, left: 0 })
const menuEl = ref<HTMLElement | null>(null)

// Where the menu was asked for (viewport px): the cursor for a right-click, the
// caret for the keyboard's menu key. The menu opens down-right from it.
let anchor = { x: 0, y: 0 }

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

function onContextMenu(event: MouseEvent) {
  const editor = props.editor
  if (!editor || !editor.isEditable) return
  // Dev builds: Shift+right-click shows the native menu (for "Inspect").
  if (import.meta.env.DEV && event.shiftKey) return
  // A long press selects text, and the system shows its own menu for that.
  if (isTouchEvent(event)) return
  event.preventDefault()

  // Controls inside blocks (a code block's language picker, the callout's emoji
  // button, a caption field, etc.) get no menu.
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('input, textarea, select, button')) return

  const view = editor.view
  const { state } = view
  const { selection } = state

  // The keyboard's menu key / Shift+F10 also fires `contextmenu`, but not with
  // the right button: open at the caret for the current selection.
  if (event.button !== 2) {
    const coords = view.coordsAtPos(selection.head)
    show(selection.empty ? 'insert' : 'selection', coords.left, coords.bottom)
    return
  }

  const hit = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (!hit) return

  // Blocks with their own UI (node views without editable text: images,
  // whiteboards, timelines, block math, etc.) get no menu.
  const inside = hit.inside >= 0 ? state.doc.nodeAt(hit.inside) : null
  if (inside && inside.isAtom && !inside.isInline) return

  // Right-click inside the selection: Copy / Cut for it.
  if (!selection.empty && isOverSelection(event, hit.pos)) {
    show('selection', event.clientX, event.clientY)
    return
  }

  // Anywhere else: put the caret where the click was, so Emoji / Paste go there.
  view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(hit.pos))))
  show('insert', event.clientX, event.clientY)
}

// Whether the right-click landed on the (non-empty) selection. Checked against
// the selected text on screen, so empty space to the right of a selected line
// doesn't count even though it maps to the selection's end position. Selections
// the browser doesn't draw as a text range (selected table cells) go by position.
function isOverSelection(event: MouseEvent, pos: number) {
  const domSelection = window.getSelection()
  if (domSelection && domSelection.rangeCount && !domSelection.isCollapsed) {
    return selectedTextRects(domSelection.getRangeAt(0)).some((r) =>
      event.clientX >= r.left && event.clientX <= r.right &&
      event.clientY >= r.top && event.clientY <= r.bottom)
  }
  const { from, to } = props.editor!.state.selection
  return pos >= from && pos <= to
}

// The boxes of the text inside `range`, one per line piece. Not the range's own
// getClientRects(): that also returns the full-width box of every paragraph the
// range wholly contains (e.g. after Select all).
function selectedTextRects(range: Range): DOMRect[] {
  const root = range.commonAncestorContainer
  const texts: Text[] = []
  if (root instanceof Text) {
    texts.push(root)
  } else {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      if (range.intersectsNode(node)) texts.push(node)
    }
  }

  const rects: DOMRect[] = []
  for (const text of texts) {
    const piece = document.createRange()
    piece.selectNodeContents(text)
    if (text === range.startContainer) piece.setStart(text, range.startOffset)
    if (text === range.endContainer) piece.setEnd(text, range.endOffset)
    rects.push(...Array.from(piece.getClientRects()))
  }
  return rects
}

function show(which: Variant, x: number, y: number) {
  props.editor?.view.focus()
  variant.value = which
  anchor = { x, y }
  pos.value = { top: y, left: x }
  open.value = true
  nextTick(fitInViewport)
}

function close() {
  open.value = false
}

// Prefer opening down-right from the anchor; flip up/left where it would leave
// the window, then keep an 8px margin to the edges (as FileTreeContextMenu does).
function fitInViewport() {
  const el = menuEl.value
  if (!el) return
  const { width, height } = el.getBoundingClientRect()
  const margin = 8
  const vw = window.innerWidth
  const vh = window.innerHeight

  let left = anchor.x
  if (left + width > vw - margin) left = anchor.x - width
  left = Math.max(margin, Math.min(left, vw - margin - width))

  let top = anchor.y
  if (top + height > vh - margin) top = anchor.y - height
  top = Math.max(margin, Math.min(top, vh - margin - height))

  pos.value = { top, left }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
// The buttons stop mousedown (see the template), so the editor keeps focus and
// its selection while one is pressed; the clipboard commands below act on it.

// Copy / Cut run the browser's own command, which fires a real copy/cut event on
// the editor: ProseMirror then puts the selection on the clipboard with its
// formatting (and Cut removes it as an undoable edit), exactly like Ctrl+C / X.
function copy() {
  document.execCommand('copy')
  close()
}

function cut() {
  document.execCommand('cut')
  close()
}

// Same as Mod-A: the text of the block the caret is in (the caret was moved to
// the right-click first). Nothing happens in an empty block.
function selectAll() {
  props.editor?.chain().focus().selectBlockContent().run()
  close()
}

// Hand over to EditorEmojiPicker, which opens at the caret.
function emoji() {
  close()
  props.editor?.view.dom.dispatchEvent(new CustomEvent(OPEN_EMOJI_PICKER))
}

// Hand over to EditorSpecialCharacters, which opens its picker at the caret (the
// same picker as the "Special Character" slash item).
function specialCharacter() {
  close()
  props.editor?.view.dom.dispatchEvent(new CustomEvent(OPEN_SPECIAL_CHARACTERS))
}

// A button can't start a real paste, so read the clipboard ourselves and hand it
// to the editor as a paste event. ProseMirror and the image file handler then
// treat it exactly like Ctrl+V: HTML keeps its formatting, plain text is parsed
// as usual, and a copied image is saved into the page and inserted.
//
// `plain` is "Paste without formatting" (like Ctrl+Shift+V): only the clipboard's
// plain text is handed over, so ProseMirror inserts it as plain paragraphs that
// take the formatting at the caret. Images are left out.
async function paste(plain = false) {
  const editor = props.editor
  close()
  if (!editor) return

  const data = plain ? await readClipboardText() : await readClipboard()
  if (!data) return

  editor.view.focus()
  editor.view.dom.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  )
}

// What's on the clipboard as a DataTransfer (text/html, text/plain and images),
// or null when it's empty or can't be read. Falls back to plain text where the
// full read isn't allowed.
async function readClipboard(): Promise<DataTransfer | null> {
  const data = new DataTransfer()
  try {
    for (const item of await navigator.clipboard.read()) {
      for (const type of item.types) {
        const blob = await item.getType(type)
        if (type === 'text/html' || type === 'text/plain') {
          data.setData(type, await blob.text())
        } else if (type.startsWith('image/')) {
          data.items.add(new File([blob], `pasted.${type.slice(6)}`, { type }))
        }
      }
    }
  } catch {
    return readClipboardText()
  }
  return data.types.length ? data : null
}

// Just the clipboard's plain text as a DataTransfer, or null when there's none or
// it can't be read.
async function readClipboardText(): Promise<DataTransfer | null> {
  try {
    const text = await navigator.clipboard.readText()
    if (!text) return null
    const data = new DataTransfer()
    data.setData('text/plain', text)
    return data
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Listeners
// ---------------------------------------------------------------------------

// Attach to the editor DOM once the editor exists; re-attach if it's replaced.
watch(
  () => props.editor,
  (editor, _prev, onCleanup) => {
    if (!editor) return
    const dom = editor.view.dom
    dom.addEventListener('contextmenu', onContextMenu)
    onCleanup(() => dom.removeEventListener('contextmenu', onContextMenu))
  },
  { immediate: true },
)

function isInMenu(event: Event) {
  return !!menuEl.value && event.target instanceof Node && menuEl.value.contains(event.target)
}

// Any right-click closes the menu first (capture phase, so it runs before the
// editor or the file tree opens their menu for the same click): only one menu is
// ever open. A right-click on the menu itself is ignored.
const onDocContextMenu = (event: MouseEvent) => {
  if (!isInMenu(event)) close()
}
// A press outside closes it. mousedown (not click) so it's gone before the press
// lands, e.g. moving the caret in the editor.
const onDocMouseDown = (event: MouseEvent) => {
  if (open.value && !isInMenu(event)) close()
}
const onKeydown = (event: KeyboardEvent) => {
  if (open.value && event.key === 'Escape') {
    event.stopPropagation()
    close()
  }
}
// The menu is fixed-positioned, so it would come loose from its spot on scroll.
const onScroll = () => close()

onMounted(() => {
  document.addEventListener('contextmenu', onDocContextMenu, true)
  document.addEventListener('mousedown', onDocMouseDown, true)
  document.addEventListener('keydown', onKeydown, true)
  document.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onScroll)
  window.addEventListener('blur', onScroll)
})

onBeforeUnmount(() => {
  document.removeEventListener('contextmenu', onDocContextMenu, true)
  document.removeEventListener('mousedown', onDocMouseDown, true)
  document.removeEventListener('keydown', onKeydown, true)
  document.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', onScroll)
  window.removeEventListener('blur', onScroll)
})
</script>

<template>
  <Teleport to="body">
    <!-- mousedown.prevent: pressing a button doesn't take focus from the editor,
         so the selection Copy / Cut act on is still there. -->
    <div
      v-if="open"
      ref="menuEl"
      class="editor-context-menu"
      :style="{ top: `${pos.top}px`, left: `${pos.left}px` }"
      @mousedown.prevent
      @contextmenu.prevent
    >

      <!-- Nothing selected: insert things at the caret -->
      <template v-if="variant === 'insert'">

        <!-- Emoji -->
        <button type="button" class="editor-context-menu__item" @click="emoji">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-480Zm0 400q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q43 0 83 8.5t77 24.5v90q-35-20-75.5-31.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-32-6.5-62T776-600h86q9 29 13.5 58.5T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm320-600v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80ZM620-520q25 0 42.5-17.5T680-580q0-25-17.5-42.5T620-640q-25 0-42.5 17.5T560-580q0 25 17.5 42.5T620-520Zm-280 0q25 0 42.5-17.5T400-580q0-25-17.5-42.5T340-640q-25 0-42.5 17.5T280-580q0 25 17.5 42.5T340-520Zm263.5 221.5Q659-337 684-400H276q25 63 80.5 101.5T480-260q68 0 123.5-38.5Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.emoji') }}</span>
        </button>

        <!-- Special character (icon as in the slash menu) -->
        <button type="button" class="editor-context-menu__item" @click="specialCharacter">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M120-120v-120h200q-84-45-132-125t-48-175q0-142 99-241t241-99q142 0 241 99t99 241q0 95-48 175T640-240h200v120H520v-204q78-14 129-75t51-141q0-92-64-156t-156-64q-92 0-156 64t-64 156q0 80 51 141t129 75v204H120Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.specialCharacter') }}</span>
        </button>

        <div class="editor-context-menu__divider"></div>

        <!-- Paste -->
        <button type="button" class="editor-context-menu__item" @click="paste()">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3H9.18q0.28-0.88 1.07-1.44T12,1q1,0 1.79,0.56T14.85,3H19q0.83,0 1.41,0.59T21,5V19q0,0.82-0.59,1.41T19,21H5Zm0-2H19V5H17V8H7V5H5V19ZM12.71,4.71Q13,4.42 13,4q0-0.43-0.29-0.71T12,3T11.29,3.29T11,4q0,0.42 0.29,0.71T12,5t0.71-0.29Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.paste') }}</span>
        </button>

        <!-- Paste without formatting (like Ctrl+Shift+V) -->
        <button type="button" class="editor-context-menu__item" @click="paste(true)">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M13.2,10.35L10.88,8.02L7.85,5H20V8H14.2l-1,2.35ZM19.8,22.6l-8.3-8.3L9.5,19H6.23L9.2,12L1.4,4.2L2.8,2.8L21.2,21.2l-1.4,1.4Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.pastePlain') }}</span>
        </button>

        <!-- Select all -->
        <button type="button" class="editor-context-menu__item" @click="selectAll">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7,17V7H17V17H7Zm2-2h6V9H9v6ZM5,19v2q-0.83,0-1.41-0.59T3,19H5ZM3,17V15H5v2H3Zm0-4V11H5v2H3ZM3,9V7H5V9H3ZM5,5H3Q3,4.17 3.59,3.59T5,3V5ZM7,21V19H9v2H7ZM7,5V3H9V5H7Zm4,16V19h2v2H11ZM11,5V3h2V5H11Zm4,16V19h2v2H15ZM15,5V3h2V5H15Zm4,16V19h2q0,0.82-0.59,1.41T19,21Zm0-4V15h2v2H19Zm0-4V11h2v2H19Zm0-4V7h2V9H19Zm0-4V3q0.83,0 1.41,0.59T21,5H19Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.selectAll') }}</span>
        </button>
        
      </template>

      <!-- Something selected: put it on the clipboard -->
      <template v-else>

        <!-- Copy -->
        <button type="button" class="editor-context-menu__item" @click="copy">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M9,18q-0.82,0-1.41-0.59T7,16V4Q7,3.17 7.59,2.59T9,2h9q0.82,0 1.41,0.59T20,4V16q0,0.82-0.59,1.41T18,18H9Zm0-2h9V4H9V16ZM5,22q-0.83,0-1.41-0.59T3,20V6H5V20H16v2H5Zm4-6V4V16Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.copy') }}</span>
        </button>

        <!-- Cut -->
        <button type="button" class="editor-context-menu__item" @click="cut">
          <span class="editor-context-menu__icon">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M19,21l-7-7L9.65,16.35q0.2,0.38 0.28,0.8Q10,17.58 10,18q0,1.65-1.17,2.82T6,22T3.18,20.83T2,18t1.18-2.83T6,14q0.43,0 0.85,0.07t0.8,0.28L10,12L7.65,9.65q-0.38,0.2-0.8,0.28T6,10Q4.35,10 3.18,8.82T2,6T3.18,3.17T6,2T8.83,3.17T10,6q0,0.43-0.07,0.85T9.65,7.65L22,20v1H19ZM15,11L13,9l6-6h3V4l-7,7ZM7.41,7.41Q8,6.82 8,6T7.41,4.59T6,4T4.59,4.59Q4,5.18 4,6T4.59,7.41T6,8Q6.83,8 7.41,7.41Zm4.94,4.94Q12.5,12.2 12.5,12t-0.15-0.35T12,11.5t-0.35,0.15T11.5,12t0.15,0.35T12,12.5t0.35-0.15ZM7.41,19.41Q8,18.83 8,18T7.41,16.59T6,16T4.59,16.59Q4,17.18 4,18t0.59,1.41T6,20q0.83,0 1.41-0.59Z"/></svg>
          </span>
          <span class="editor-context-menu__label">{{ t('editorNote.contextMenu.cut') }}</span>
        </button>

      </template>

    </div>
  </Teleport>
</template>

<style scoped>
/* Same look as the app's other menus (FileTreeContextMenu.vue, NoteMenu.vue).
   Fixed + teleported to <body>, positioned by inline top/left, above the editor. */
.editor-context-menu {
  position: fixed;
  z-index: 1000;

  display: flex;
  flex-direction: column;
  min-width: 210px;
  padding: var(--menu-padding);
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  user-select: none;

  cursor: default;
}

/* ------------------------------------------------------------------------------------
Divider
------------------------------------------------------------------------------------ */

.editor-context-menu__divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}

/* ------------------------------------------------------------------------------------
Button
------------------------------------------------------------------------------------ */

/* One action row: icon + label */
.editor-context-menu__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;

  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.editor-context-menu__item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.editor-context-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover */
  transition-property: color;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.editor-context-menu__item:hover .editor-context-menu__icon {
  color: inherit;
}
</style>
