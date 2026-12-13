<script setup>
// -----------------------------------------------------------------------
// EditorDragHandle
//
// The left-gutter controls that appear next to whichever block the mouse is
// over: an "add" button (+) and a drag grip (⠿). TipTap's <DragHandle> owns
// the hover/show/hide + positioning (floating-ui, placement "left-start")
// and makes its whole element draggable for reordering.
//
//   +  → inserts a new block below (or reuses the current empty line) and
//        opens the existing "/" slash menu there. We learn which block the
//        handle points at from its onNodeChange callback.
//   ⠿  → drag to reorder, or click to open a small popup menu whose "Duplicate"
//        button inserts a copy of the block the handle points at right below it,
//        and whose "Delete" button removes it. Clicking anywhere else on the
//        screen (or pressing Escape) closes the menu.
//
// The handle can target blocks at any depth (see NESTED_DRAG below), so an
// individual list item can be grabbed and reordered on its own rather than
// dragging the whole list. A list's first item is the exception: its handle is
// the whole list's (see LIST_FIRST_ITEM_HANDLE).
//
// The `editor` prop may be null on first render (useEditor's ref starts
// null), so the handle is guarded with v-if.
//
// Read full documentation at 
// https://tiptap.dev/docs/editor/extensions/functionality/drag-handle-vue
//
// -----------------------------------------------------------------------

import { ref, shallowRef, nextTick, onBeforeUnmount } from 'vue'
import { DragHandle } from '@tiptap/extension-drag-handle-vue-3'
import { defaultRules } from '@tiptap/extension-drag-handle'
import { currentPageUuid } from '../page-context/PageContext'
import { alignToFirstLine } from './handleAnchor'
import { withCopiedBoards } from '../whiteboard-block/whiteboardBlockStore'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// Nested drag config. `nested` lets the handle target a block at any depth so an
// individual (possibly nested) list item can be grabbed on its own, rather than
// always dragging its top-level list. The built-in default rules make the
// listItem (not the item's content paragraph) the drag target; which item stands
// for the whole list is LIST_FIRST_ITEM_HANDLE's job (below).
//
// The one thing we override is edge detection. Its default ('left', threshold
// 12) deducts `strength * depth` from deeper nodes whenever the cursor is within
// 12px of an element's LEFT edge, which makes it prefer the parent/top-level
// block. Our handle sits in the left gutter, so that parent-preference fires
// almost every time and nested items become unreachable. A negative threshold
// disables that left-edge bias, so the deepest node under the cursor wins and
// nested items are targeted reliably (per TipTap's nested drag-handle example).
//
// We also add a custom rule so a table only has one handle, for the whole table.
// With nested drag, the deepest node under the cursor wins (see edge detection
// above), so hovering a table would otherwise surface a handle for the paragraph
// inside a cell. This rule excludes (score deduction >= 1000) the table's
// structural nodes and any content living inside a cell, which leaves the table
// itself as the target anywhere over it and in the gutter beside it.
// (KeepHandleOverTable keeps the handle up while the pointer is on the table's
// row/column handles.)
//
// Custom rules run after TipTap's default rules, which NESTED_DRAG lists itself
// (all but listWrapperDeprioritize). A second custom rule
// (CALLOUT_FIRST_LINE_HANDLE below) gives a callout's first line the handle for
// the whole callout.
const NO_TABLE_CELL_HANDLE = {
  id: 'exclude-table-cells',
  evaluate: ({ node, $pos, depth }) => {
    const name = node.type.name
    if (name === 'tableRow' || name === 'tableCell' || name === 'tableHeader') return 1000
    // Content nodes (e.g. the cell's paragraphs): exclude if any ancestor is a cell.
    // Only the node's own ancestors count: $pos is the spot under the pointer, so
    // for the table itself the hovered cell is on that path too, below the table.
    for (let d = depth - 1; d > 0; d--) {
      const ancestor = $pos.node(d).type.name
      if (ancestor === 'tableCell' || ancestor === 'tableHeader') return 1000
    }
    return 0
  },
}

// A callout's first line has no handle of its own: hovering it surfaces the
// handle for the whole callout instead (like TipTap's own `listItemFirstChild`
// rule does for list items). Every other block in a callout keeps its own
// handle. It ties with the callout and the deeper node wins.
//
// "First line" is every node on the path down the callout's first children, so
// a callout that starts with a list still hands its first item's handle to the
// callout (the list's later items keep theirs). Walking up from the candidate:
// any node that isn't its parent's first child ends the check; reaching a
// callout through first children only excludes the candidate.
const CALLOUT_FIRST_LINE_HANDLE = {
  id: 'callout-first-line',
  evaluate: ({ $pos, depth }) => {
    for (let d = depth; d > 0; d--) {
      if ($pos.index(d - 1) !== 0) return 0
      if ($pos.node(d - 1).type.name === 'callout') return 1000
    }
    return 0
  },
}

// A list's first item has no handle of its own: hovering it surfaces the handle
// for the whole list, so dragging it moves the list and "Delete" removes the list.
// Every other item keeps its own handle. This applies at every level, so the first
// item of a nested list stands for that nested list only.
//
// TipTap's default rules keep the handle off list wrappers entirely
// (listWrapperDeprioritize), so that rule is left out (see NESTED_DRAG below) and
// this one takes its place:
//   - a list wrapper is a target only while the pointer is in its first item;
//   - a first item itself is never a target, so its list wins.
// "Wrapper" and "item" are recognised the same way TipTap does: a node whose first
// child is a listItem/taskItem is a list.
const LIST_ITEM_TYPES = ['listItem', 'taskItem']

const LIST_FIRST_ITEM_HANDLE = {
  id: 'list-first-item',
  evaluate: ({ node, depth, isFirst, $pos }) => {
    if (LIST_ITEM_TYPES.includes(node.type.name)) return isFirst ? 1000 : 0
    if (LIST_ITEM_TYPES.includes(node.firstChild?.type.name)) {
      return $pos.index(depth) === 0 ? 0 : 1000
    }
    return 0
  },
}

// Defined at module scope (not inline in the template) so the same object
// identity is reused across renders and the plugin isn't re-initialized each
// time as the TipTap docs recommend. The default rules are listed here (minus
// listWrapperDeprioritize, see LIST_FIRST_ITEM_HANDLE) rather than left on.
const NESTED_DRAG = {
  edgeDetection: { threshold: -16 },
  defaultRules: false,
  rules: [
    ...defaultRules.filter((rule) => rule.id !== 'listWrapperDeprioritize'),
    LIST_FIRST_ITEM_HANDLE,
    NO_TABLE_CELL_HANDLE,
    CALLOUT_FIRST_LINE_HANDLE,
  ],
}

const props = defineProps({
  editor: {
    type: Object,
    default: null,
  },
})

// The block the handle is currently anchored to (updated as the mouse moves
// between blocks). Used to place the "+" insertion. A shallowRef, so the node stays
// ProseMirror's own object rather than a Vue proxy of it (Duplicate compares it with
// the document's node to check the block is still in place).
const currentNode = shallowRef(null)
const currentPos = ref(null)

// Whether the handle is currently over a bullet/ordered list item. A list
// item's <li> box is indented by the list's own left padding, so (since the
// handle anchors to that box's left edge) its handle sits further right than a
// paragraph's. We tag the handle with a class in that case so its gap can be
// tuned on its own (see `.drag-handle--list-item` in the styles below).
// Only `listItem`; task-list items already start at the content edge.
const isListItem = ref(false)

// -----------------------------------------------------------------------
// Lining up with the first line
// -----------------------------------------------------------------------
// TipTap puts the handle's top level with the top of the block's box. The
// middleware moves it down until its middle is level with the block's first line
// (see handleAnchor.ts). TipTap calls onNodeChange right before it places the
// handle, so the block is known by then.
let anchorBlock = null

const POSITION_CONFIG = {
  middleware: [alignToFirstLine(() => anchorBlock)],
}

// -----------------------------------------------------------------------
// Sliding between blocks
// -----------------------------------------------------------------------
// TipTap moves the handle by writing its inline left/top, and the styles below
// transition those, so the handle slides from block to block. A hidden handle
// (after typing, leaving the editor or a drag) keeps its old left/top, though, so
// when it shows again it must be placed without sliding: it would otherwise
// sweep in from wherever it was last.
//
// TipTap calls onNodeChange before it shows the handle and places it (the
// position lands a few microtasks later, still before the next paint), so the
// handle's own visibility here tells whether it is hidden. While `placing` is
// set, the transition is off; it comes back two frames later, once the new
// position has been painted.
const handleRef = ref(null)
const placing = ref(true)
let placingFrame = 0

function placeWithoutSliding() {
  placing.value = true
  cancelAnimationFrame(placingFrame)
  placingFrame = requestAnimationFrame(() => {
    placingFrame = requestAnimationFrame(() => {
      placing.value = false
    })
  })
}

onBeforeUnmount(() => cancelAnimationFrame(placingFrame))

function handleNodeChange({ node, pos }) {
  const el = handleRef.value?.$el
  if (node && (!el || el.style.visibility === 'hidden')) placeWithoutSliding()

  currentNode.value = node
  currentPos.value = pos
  isListItem.value = node?.type?.name === 'listItem'
  anchorBlock = node && pos >= 0 ? props.editor?.view.nodeDOM(pos) ?? null : null
}

// -----------------------------------------------------------------------
// Block menu (opened by clicking the grip)
// -----------------------------------------------------------------------

// The grip is both a drag source (owned by <DragHandle>) and a click target.
// A real drag ends in a native dragstart and fires no click, so a plain click
// on the grip (press + release without dragging) opens this menu.
//
// The menu is teleported to <body> and positioned: fixed from the grip's
// viewport rect captured at click time. That keeps it alive even though
// <DragHandle> hides itself once the pointer leaves the block: the menu no
// longer lives inside the handle, and it acts on a snapshot of the block the
// handle pointed at (menuNode/menuPos) rather than the live currentNode/Pos,
// which keep tracking the pointer.
// Space between the menu's right edge and the grip, and the least room kept to the
// window's left edge.
const MENU_GAP_PX = 4
const MENU_EDGE_PX = 8

const menuOpen = ref(false)
const menuX = ref(0)
const menuY = ref(0)
const menuEl = ref(null)
let menuNode = null
let menuPos = null

function openMenu(event) {
  // Snapshot the targeted block so the menu is unaffected by later hover moves.
  menuNode = currentNode.value
  menuPos = currentPos.value
  if (menuNode === null || menuPos === null || menuPos < 0) return

  // Open the menu to the left of the grip, its top level with the grip's, so it
  // covers the "+" button. Its width is only known once it's rendered, so it's
  // placed after the next DOM update (still before the browser paints, so it never
  // shows in the wrong spot). It never goes past the window's left edge.
  const rect = event.currentTarget.getBoundingClientRect()
  menuX.value = rect.left
  menuY.value = rect.top
  menuOpen.value = true
  nextTick(() => {
    const width = menuEl.value?.offsetWidth ?? 0
    menuX.value = Math.max(MENU_EDGE_PX, rect.left - MENU_GAP_PX - width)
  })

  // Close on any outside interaction. `capture` + the next-tick guard (the
  // opening click is still propagating) keep this click from closing it again.
  window.addEventListener('mousedown', onOutsidePointer, true)
  window.addEventListener('keydown', onMenuKeydown, true)
}

function closeMenu() {
  if (!menuOpen.value) return
  menuOpen.value = false
  menuNode = null
  menuPos = null
  window.removeEventListener('mousedown', onOutsidePointer, true)
  window.removeEventListener('keydown', onMenuKeydown, true)
}

function onOutsidePointer(event) {
  // Clicks inside the menu are handled by its own buttons.
  if (menuEl.value && menuEl.value.contains(event.target)) return
  closeMenu()
}

function onMenuKeydown(event) {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeMenu()
  }
}

function deleteBlock() {
  const editor = props.editor
  const node = menuNode
  const pos = menuPos
  closeMenu()
  if (!editor || node === null || pos === null || pos < 0) return

  editor
    .chain()
    .focus()
    .deleteRange({ from: pos, to: pos + node.nodeSize })
    .run()
}

// Insert a copy of the block right below it. "The block" is whatever Delete would
// remove: a paragraph, a whole list (from its first item), a single list item, etc.
// Whiteboards in it get their own copy of the board file under a new id (see
// withCopiedBoards), since two blocks sharing one file would overwrite each other.
// That copy is async, so the original is checked to still be in place before the
// insert; if the note changed in the meantime, nothing is inserted.
async function duplicateBlock() {
  const editor = props.editor
  const node = menuNode
  const pos = menuPos
  closeMenu()
  if (!editor || node === null || pos === null || pos < 0) return

  const pageUuid = currentPageUuid(editor)
  if (!pageUuid) return

  let copy
  try {
    copy = await withCopiedBoards(node.toJSON(), pageUuid)
  } catch (err) {
    console.error('[drag handle] failed to duplicate a whiteboard:', err)
    return
  }
  if (editor.isDestroyed || editor.state.doc.nodeAt(pos) !== node) return

  editor.chain().focus().insertContentAt(pos + node.nodeSize, copy).run()
}

onBeforeUnmount(closeMenu)

function openSlashMenu() {
  const editor = props.editor
  const node = currentNode.value
  const pos = currentPos.value
  if (!editor || node === null || pos === null || pos < 0) return

  // Inserting "/" programmatically triggers the slash suggestion, exactly as
  // typing it would. Reuse the current line if it's already an empty text
  // block, otherwise add a fresh paragraph right below.
  const isEmptyTextblock = node.isTextblock && node.content.size === 0

  if (isEmptyTextblock) {
    editor.chain().focus().setTextSelection(pos + 1).insertContent('/').run()
  } else {
    const insertAt = pos + node.nodeSize
    editor
      .chain()
      .focus()
      .insertContentAt(insertAt, { type: 'paragraph' })
      .setTextSelection(insertAt + 1)
      .insertContent('/')
      .run()
  }
}
</script>

<template>
  <DragHandle
    v-if="editor"
    ref="handleRef"
    :editor="editor"
    :nested="NESTED_DRAG"
    :compute-position-config="POSITION_CONFIG"
    :on-node-change="handleNodeChange"
    class="drag-handle"
    :class="{
      'drag-handle--list-item': isListItem,
      'drag-handle--placing': placing,
    }"
  >
    <button
      type="button"
      class="drag-handle__add"
      draggable="false"
      :aria-label="t('editorNote.dragHandle.insertBelow')"
      @click.stop="openSlashMenu"
    >
      <svg viewBox="0 0 14 14" width="15" height="15" aria-hidden="true">
        <path d="M7 2v10M2 7h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
      </svg>
    </button>

    <button
      type="button"
      class="drag-handle__grip"
      :aria-label="t('editorNote.dragHandle.options')"
      @click.stop="openMenu"
    >
      <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true">
        <circle cx="2.5" cy="3" r="1.3" />
        <circle cx="7.5" cy="3" r="1.3" />
        <circle cx="2.5" cy="8" r="1.3" />
        <circle cx="7.5" cy="8" r="1.3" />
        <circle cx="2.5" cy="13" r="1.3" />
        <circle cx="7.5" cy="13" r="1.3" />
      </svg>
    </button>
  </DragHandle>

  <!-- Block menu, teleported to <body> so it outlives the handle's hover and
       floats above the editor. Shown while menuOpen; closed by an outside
       click or Escape (see openMenu/closeMenu). -->
  <Teleport to="body">
    <div
      v-if="menuOpen"
      ref="menuEl"
      class="drag-handle-menu"
      :style="{ left: menuX + 'px', top: menuY + 'px' }"
    >
      <button type="button" class="drag-handle-menu__item" @click="duplicateBlock">

        <span class="drag-handle-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
            <path
              d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"
            />
          </svg>
        </span>

        <span class="drag-handle-menu__label">{{ t('editorNote.dragHandle.duplicate') }}</span>

      </button>

      <button type="button" class="drag-handle-menu__item" @click="deleteBlock">

        <span class="drag-handle-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
            <path
              d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"
            />
          </svg>
        </span>

        <!-- Label text, do not color in warning red as this is a common action here -->
        <span class="drag-handle-menu__label">{{ t('common.delete') }}</span>

      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.drag-handle {
  display: flex;
  align-items: center;
  /* gap: 1px; */

  /* Spacing between drag-handle and block. The handle is anchored 
    by its right edge (floating-ui, "left-start"), so right padding 
    widens the gap between the controls and the block. 
    Make sure to also change left padding in ".ProseMirror" in 
    "TipTapEditor.vue" to not push the handle out of the screen */
  /* padding-right: 24px; */
  padding-right: 14px;

  /* The whole element is the drag source; the grip just signals it. */
  cursor: grab;

  /* Slide to the next block rather than jump (see "Sliding between blocks" in
     the script). */
  transition-property: left, top;
  transition-duration: var(--note-drag-handle-move-transition-duration);
  transition-timing-function: var(--note-drag-handle-move-transition-timing-function);
}

/* Placed where it shows again, without sliding there. */
.drag-handle--placing {
  transition: none;
}

/* Spacing knob for list items only. Their <li> box is indented (~24px: the
   list's 1.3rem padding-left + the item's 0.2rem margin-left), so the handle
   (anchored to that box's left edge) starts further right than for a paragraph.
   Because floating-ui aligns the handle's RIGHT edge to the block, extra
   right-padding widens the gap and pulls the icons back toward the gutter.
   This is the one value to change: raise it to move a list item's handle further
   left (~38px lines it up with paragraph handles), lower it for less. */
.drag-handle--list-item {
  padding-right: 38px;
}

.drag-handle:active {
  cursor: grabbing;
}

.drag-handle__add,
.drag-handle__grip {
  display: flex;
  align-items: center;
  justify-content: center;
  
  /* A 32x32 box holding a 24px icon. */
  box-sizing: border-box;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--note-drag-handle-icon-color);
  transition-property: background, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.drag-handle__add {
  cursor: pointer;
}

.drag-handle__add:hover,
.drag-handle__grip:hover {
  background: var(--note-drag-handle-background-hover);
  color: var(--note-drag-handle-icon-color-hover);
}

.drag-handle__grip {
  cursor: pointer;
}

.drag-handle__grip svg {
  fill: currentColor;
}

/* Block menu popup (teleported to <body>). Styled like the app's other menus
   (NoteMenu.vue, FileTreeContextMenu.vue): same --menu-* theme tokens,
   radius, padding and shadow. */
.drag-handle-menu {
  position: fixed;
  z-index: 40;
  display: flex;
  flex-direction: column;
  min-width: 150px;
  padding: 8px;
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  font-size: var(--font-size-md);
  user-select: none;
}

/* One row: icon + label. */
.drag-handle-menu__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-lg);
  background: transparent;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.drag-handle-menu__item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.drag-handle-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.drag-handle-menu__icon svg {
  width: 18px;
  height: 18px;
}

.drag-handle-menu__item:hover .drag-handle-menu__icon {
  color: inherit;
}
</style>
