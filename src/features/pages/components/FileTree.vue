<!--
Recursively renders a list of page-tree nodes. Every node is a page: its name
links to the editor route (click to open), and when it has children a disclosure
chevron (revealed on hover over its icon) toggles them. Children render through
this same component (self-referenced by filename). The more-actions button opens
the shared <FileTreeContextMenu> (mounted once in the Sidebar) via the
useFileTreeContextMenu store.
-->

<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import type { PageNode } from '@/features/pages/model/types'
import { useFileTreeContextMenu } from '@/features/pages/composables/useFileTreeContextMenu'
import { useFileTreeCollapse } from '@/features/pages/composables/useFileTreeCollapse'
import { dropPositionAt, useFileTreeDrag } from '@/features/pages/composables/useFileTreeDrag'
import { useFileTreeTouchDrag } from '@/features/pages/composables/useFileTreeTouchDrag'
import { useFilesStore } from '@/features/pages/stores/useFileStore'
import PageIcon from '@/features/pages/components/PageIcon.vue'
import { isTouchEvent, isTouchScreen } from '@/shared/screen'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// `root` marks the top-level instance (rendered by the Sidebar). Only that one
// draws the header; the recursive child instances render just their <ul>.
// `sectionCollapsed` (root only) hides the whole tree below the header.
const props = defineProps<{ nodes: PageNode[]; root?: boolean; sectionCollapsed?: boolean }>()
const emit = defineEmits<{ 'toggle-section': [] }>()

// Shared collapsed-pages state (app-level singleton, so it can also be driven
// from elsewhere, e.g. auto-expanding a page after adding a child). Every
// FileTree level uses the same Set. The initial "collapse everything" pass is
// driven by the files store on load (see useFileStore.load), so it's already
// populated by the time this renders.
const { collapsed, toggle, expand, collapseAll } = useFileTreeCollapse()

// Shared context menu (rendered once by <FileTreeContextMenu>). The kebab opens
// it next to the button; right-clicking a row opens it at the cursor (and
// suppresses the native WebView menu). `menu.isOpenFor` tells us which row is
// currently showing it.
const menu = useFileTreeContextMenu()

const router = useRouter()
const route = useRoute()
const filesStore = useFilesStore()

// A page is a "parent" (gets a disclosure chevron + collapsible children) only
// when it actually has children.
function hasChildren(node: PageNode): boolean {
  return !!(node.children && node.children.length)
}

// The row for the page currently open in the editor.
function isActive(node: PageNode): boolean {
  return route.params.uuid === node.uuid
}

// Opening a page expands every page above it, so its row is never hidden inside
// a collapsed parent, however it was opened (the tree, Recents, search, a page
// reference). Only the root instance does this, once. It runs again after a
// reload (`pages` is replaced only then), since the load collapses everything;
// in-place edits keep the same array, so a parent the user collapsed stays
// collapsed until another page is opened.
if (props.root) {
  watch(
    [() => route.params.uuid, () => filesStore.pages],
    ([uuid]) => {
      if (typeof uuid !== 'string') return
      const path = filesStore.findPath(uuid)
      if (!path) return
      for (const ancestor of path.slice(0, -1)) expand(ancestor.uuid)
    },
    { immediate: true },
  )
}

// Icon click: toggle children for a parent page, otherwise open the page (so a
// leaf page's icon behaves like its label).
function onIconClick(node: PageNode) {
  if (hasChildren(node)) toggle(node.uuid)
  else router.push(`/edit-file/${node.uuid}`)
}

// ---------------------------------------------------------------------------
// Drag-and-drop reorder / reparent
// ---------------------------------------------------------------------------
// `drag` is the app-level singleton holding the in-flight drag; the store owns
// the actual tree mutation (moveNode) and the validity rule (canMoveNode).

const drag = useFileTreeDrag()

// The same with a finger. The root instance draws the page that follows it.
const touchDrag = useFileTreeTouchDrag()
if (props.root) onBeforeUnmount(touchDrag.cancel)

// A long press sends this too, but a held row opens the menu by itself, on release.
function onContextMenu(event: MouseEvent, node: PageNode) {
  if (!isTouchEvent(event) && !touchDrag.isPressed()) menu.openAt(event, node, 'tree')
}

// Start dragging a row. setData is required for the drag to fire in Firefox.
function onDragStart(event: DragEvent, node: PageNode) {
  if (touchDrag.isPressed()) return event.preventDefault()
  drag.start(node.uuid)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', node.uuid)
  }
}

// While hovering a row, decide where the drop would land from the cursor's
// vertical position within it. Every page accepts all three zones (before /
// inside / after). Only mark and allow the drop when the store says the
// move is valid, so the indicator never lies.
function onDragOver(event: DragEvent, node: PageNode) {
  const source = drag.state.sourceUuid
  if (!source) return

  const position = dropPositionAt(event.currentTarget as HTMLElement, event.clientY)

  if (!filesStore.canMoveNode(source, node.uuid, position)) {
    if (drag.state.targetUuid === node.uuid) drag.clearTarget()
    return // not a valid target: no preventDefault -> can't drop here
  }

  drag.setTarget(node.uuid, position)
  event.preventDefault() // allow the drop
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}

// Commit the move, and reveal the destination when dropping into a collapsed
// page so the moved node isn't hidden.
function onDrop(node: PageNode) {
  const source = drag.state.sourceUuid
  const position = drag.state.position
  if (source && position) {
    filesStore.moveNode(source, node.uuid, position)
    if (position === 'inside') expand(node.uuid)
  }
  drag.clear()
}

// The drop indicator for `node`, or null.
function dropClass(node: PageNode) {
  if (drag.state.targetUuid !== node.uuid) return null
  return {
    before: 'is-drop-before',
    after: 'is-drop-after',
    inside: 'is-drop-inside',
  }[drag.state.position ?? 'before']
}

// ---------------------------------------------------------------------------
// Header add button (top-level instance only)
// ---------------------------------------------------------------------------
// With no reference node it adds a page at the tree root.

async function createNote() {
  const node = await filesStore.addPageAtRoot('note')
  if (node) router.push(`/edit-file/${node.uuid}`)
}

// Collapse every page in the tree (header button).
function collapseAllPages() {
  collapseAll(props.nodes)
}

// Clicking the header title hides or shows the whole tree (root instance only).
// The state comes in as the `sectionCollapsed` prop (the Sidebar saves it in
// settings.json), so the title only asks for the change.
function toggleSection() {
  emit('toggle-section')
}
</script>

<template>
  <!-- Single root element so the `class="file-tree__children"` passed on the
       recursive call still falls through to one node. -->
  <div class="file-tree-wrapper">

  <!-- Header (top-level instance only): title. Hidden while there are no pages. -->
  <div v-if="root && nodes.length" class="file-tree-header">

    <!-- Click to show or hide the whole tree. The chevron points down when
         expanded and right when collapsed, as on the page rows. -->
    <span
      class="file-tree-header__title"
      role="button"
      tabindex="0"
      :aria-expanded="!sectionCollapsed"
      @click="toggleSection"
      @keydown.enter.prevent="toggleSection"
      @keydown.space.prevent="toggleSection"
    >
      {{ t('pages.fileTree.title') }}
      <svg v-if="!sectionCollapsed" class="file-tree-header__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>
      <svg v-else class="file-tree-header__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
    </span>

    <!-- <div class="file-tree-header__actions">
      <button type="button" class="file-tree-header__btn" aria-label="Add page" @click="createNote">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h360v80H200v560h560v-360h80v360q0 33-23.5 56.5T760-120H200Zm120-160v-80h320v80H320Zm0-120v-80h320v80H320Zm0-120v-80h320v80H320Zm360-80v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80Z"/></svg>
      </button>

      <button type="button" class="file-tree-header__btn" aria-label="Collapse all" @click="collapseAllPages">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="m356-160-56-56 180-180 180 180-56 56-124-124-124 124Zm124-404L300-744l56-56 124 124 124-124 56 56-180 180Z"/></svg>
      </button>
    </div> -->
  </div>

  <ul v-if="!root || !sectionCollapsed" class="file-tree">
    <li v-for="node in nodes" :key="node.uuid" class="file-tree__item">

      <!-- Page row: disclosure/icon + name (opens) + more-actions. -->
      <div
        class="file-tree__row"
        :class="[{
          'is-menu-open': menu.isOpenFor(node, 'tree'),
          'is-active': isActive(node),
          'is-lifted': touchDrag.state.node?.uuid === node.uuid,
        }, dropClass(node)]"
        :data-file-tree-page="node.uuid"
        :draggable="!isTouchScreen"
        @dragstart="onDragStart($event, node)"
        @dragover="onDragOver($event, node)"
        @drop="onDrop(node)"
        @dragend="drag.clear()"
        @touchstart.passive="touchDrag.onStart($event, node)"
        @touchmove="touchDrag.onMove"
        @touchend="touchDrag.onEnd"
        @touchcancel="touchDrag.cancel"
        @contextmenu.prevent.stop="onContextMenu($event, node)"
      >
        <button
          type="button"
          class="file-tree__icon"
          :class="{ 'file-tree__icon--toggle': hasChildren(node) }"
          :aria-label="t(hasChildren(node)
            ? (collapsed.has(node.uuid) ? 'pages.fileTree.expand' : 'pages.fileTree.collapse')
            : 'pages.fileTree.open', { title: node.title })"
          :aria-expanded="hasChildren(node) ? !collapsed.has(node.uuid) : undefined"
          @click.stop="onIconClick(node)"
        >
          <!-- Default: the page icon (emoji or placeholder). For a parent page it
               is swapped for a chevron on hover (see .file-tree__icon-hover). -->
          <span class="file-tree__icon-main">
            <PageIcon :type="node.type" :icon="node.icon" />
          </span>
          <!-- Parent pages only: chevron on hover, down when expanded, right when collapsed. -->
          <span v-if="hasChildren(node)" class="file-tree__icon-hover">
            <svg v-if="!collapsed.has(node.uuid)" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>
            <svg v-else xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
          </span>
        </button>

        <RouterLink
          :to="`/edit-file/${node.uuid}`"
          class="file-tree__label"
          draggable="false"
        >{{ node.title }}</RouterLink>

        <!-- More-actions button: appears on hover, pinned right, overlays text. -->
        <span class="file-tree__actions" role="button" @click.stop.prevent="menu.open($event, node, 'tree')">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M240-400q-33 0-56.5-23.5T160-480q0-33 23.5-56.5T240-560q33 0 56.5 23.5T320-480q0 33-23.5 56.5T240-400Zm240 0q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm240 0q-33 0-56.5-23.5T640-480q0-33 23.5-56.5T720-560q33 0 56.5 23.5T800-480q0 33-23.5 56.5T720-400Z"/></svg>
        </span>
      </div>

      <!-- Children render below the row when the page is expanded. -->
      <FileTree
        v-if="node.children && node.children.length && !collapsed.has(node.uuid)"
        :nodes="node.children"
        class="file-tree__children"
      />

    </li>
  </ul>

  <!-- The page being moved with a finger, above it. A mouse gets its picture of the row
       from the browser. -->
  <Teleport v-if="root && touchDrag.state.node" to="body">
    <div class="file-tree-lifted" :style="{ '--_x': `${touchDrag.state.x}px`, '--_y': `${touchDrag.state.y}px` }">
      <PageIcon :type="touchDrag.state.node.type" :icon="touchDrag.state.node.icon" />
      <span class="file-tree-lifted__title">{{ touchDrag.state.node.title }}</span>
    </div>
  </Teleport>

  </div>
</template>

<style scoped>
/* --------------------------------------------------------------------------
Header with title and buttons
-------------------------------------------------------------------------- */

.file-tree-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 20px;
  padding-bottom: 5px;
}

.file-tree-header__title {
  color: var(--sidebar-section-label-text-color);
  font-size: var(--font-size-xs);
  font-weight: bold;
  padding-left: 10px;
  /* Clickable: toggles the tree below. Flex lines the chevron up with the text. */
  display: inline-flex;
  align-items: center;
  gap: 2px;
  cursor: pointer;
  user-select: none;
}

/* Section toggle chevron, in the title's own color. */
.file-tree-header__chevron {
  flex: none;
  width: 14px;
  height: 14px;
  fill: currentColor;
}

/* --------------------------------------------------------------------------
Filetree
-------------------------------------------------------------------------- */

.file-tree {
  list-style: none;
  margin: 0;
  padding: 0;
}

.file-tree__children {
  padding-left: 10px;  /* Indent of nested levels */
}

.file-tree__row {
  position: relative; /* positioning context for the hover actions button */
  display: flex;
  align-items: center;
  width: 100%;
  padding: 8px 0px;
  border: none;
  border-radius: var(--radius-lg);
  background: none;

  color: var(--sidebar-item-text-color);
  text-align: left;
  text-decoration: none;

  cursor: pointer;
  user-select: none;

  /* Ease the hover highlight in/out instead of snapping instantly. */
  transition-property: background-color, color, transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.file-tree__row:hover {
  background: var(--sidebar-item-background-hover);
  color: var(--sidebar-item-text-color-hover);
  transform: translateX(var(--sidebar-item-offset-hover));
}

/* Active page: The row whose page is open in the editor. */
.file-tree__row.is-active {
  background: var(--sidebar-item-background-selected);
  color: var(--sidebar-item-text-color-selected);
  font-weight: var(--sidebar-item-font-weight-selected);
  transition-property: background-color, transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* --------------------------------------------------------------------------
Label text
-------------------------------------------------------------------------- */

.file-tree__label {
  /* flex + min-width:0 lets the label shrink inside the row so the ellipsis can
     kick in (a flex item's default min-width:auto would otherwise refuse to
     shrink below its text and just overflow). */
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--font-size-md);
  padding-left: 10px;

  color: inherit;
  text-decoration: none;
}

/* On hover (or while its menu is open) the actions button appears pinned to the
   right. Reserve room for it so the label truncates with an ellipsis instead of
   sliding under the button. 34px ≈ the button (18px icon + 2px padding each
   side) plus its 8px right inset and a small gap. */
.file-tree__row:hover .file-tree__label,
.file-tree__row.is-menu-open .file-tree__label {
  margin-right: 34px;
}

/* --------------------------------------------------------------------------
Icon
-------------------------------------------------------------------------- */

.file-tree__icon {
  /* Grid so the two icon layers (page glyph + hover chevron) stack in a single
     cell and can crossfade. Grid items are blockified, which also drops the
     inline baseline strut that would otherwise make the row 2px taller. */
  display: grid;
  place-items: center;
  /* Fixed square so every icon occupies the same box, width keeps all labels
     starting at the same x, and height keeps every row the same height whether
     the icon is an 18px SVG or a shorter (~12px) emoji glyph. */
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  font-size: var(--font-size-lg);  /* Size of emoji */
  line-height: 1;
  /* The label's own padding-left is the gap to the title, as in Recents
     (PageList.vue), so both lists put the title at the same x. */
  margin-left: 10px;

  /* It's a button now (toggles children / opens the page). */
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  appearance: none;
}

/* Fallback SVG icon (shown when a node has no `icon`). */
.file-tree__icon svg {
  display: block;
  width: 18px;
  height: 18px;
  fill: var(--sidebar-item-icon-color);
  transition: fill var(--transition-duration) var(--transition-timing-function);
}

.file-tree__row:hover .file-tree__icon svg {
  fill: var(--sidebar-item-icon-color-hover);
}

/* Page glyph (default) and hover chevron share one grid cell and crossfade on
   hover, so the switch animates instead of snapping. Only parent pages have the
   chevron layer (.file-tree__icon--toggle). */
.file-tree__icon-main,
.file-tree__icon-hover {
  grid-area: 1 / 1;
  display: flex;
  align-items: center;
  /* Centred on the 18px box: an emoji is a little wider and overhangs it evenly
     on both sides, as in Recents, instead of only to the right. */
  justify-content: center;
  width: 18px;
  transition-property: opacity, transform;
  transition-duration: var(--sidebar-file-tree-chevron-transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* Chevron stays hidden until hover, shrunk and slightly rotated so it pops and
   twists into place as it fades in. */
.file-tree__icon-hover {
  opacity: 0;
  transform: scale(0.6) rotate(-45deg);
}

/* On row hover, a parent page's glyph fades out and its chevron fades in. */
.file-tree__row:hover .file-tree__icon--toggle .file-tree__icon-main {
  opacity: 0;
  transform: scale(0.85);
}

.file-tree__row:hover .file-tree__icon--toggle .file-tree__icon-hover {
  opacity: 1;
  transform: scale(1) rotate(0);
}

/* --------------------------------------------------------------------------
More-actions button (hover, right-aligned, overlaying the label)
-------------------------------------------------------------------------- */

.file-tree__actions {
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);

  display: none; /* revealed on row hover */
  align-items: center;
  justify-content: center;

  padding: 2px;
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.file-tree__row:hover .file-tree__actions,
.file-tree__row.is-menu-open .file-tree__actions {
  display: inline-flex;
}

.file-tree__actions svg {
  display: block;
  width: 18px;
  height: 18px;
  /* Only shown on a hovered row (or while its menu is open): the icon's hover color. */
  fill: var(--sidebar-item-icon-color-hover);
}

/* --------------------------------------------------------------------------
Drag-and-drop drop indicators
-------------------------------------------------------------------------- */

/* Sibling drop (reorder): a thin accent line above ('before') or below
   ('after') the row under the cursor. Drawn with ::after so it overlays without
   affecting layout, the row is already position: relative. */
.file-tree__row.is-drop-before::after,
.file-tree__row.is-drop-after::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--sidebar-file-tree-drop-indicator-color);
  border-radius: 2px;
}

.file-tree__row.is-drop-before::after { top: -1px; }
.file-tree__row.is-drop-after::after { bottom: -1px; }

/* Nested drop (reparent): ring the target page to show the node lands inside it.
   Inset box-shadow keeps it from nudging the layout. */
.file-tree__row.is-drop-inside {
  box-shadow: inset 0 0 0 2px var(--sidebar-file-tree-drop-indicator-color);
  background: var(--sidebar-file-tree-drop-target-background);
}

/* The page a finger moves: its row fades, and a copy floats above the finger. */
.file-tree__row.is-lifted {
  opacity: 0.4;
}

.file-tree-lifted {
  --_width: min(240px, 100vw - 16px);

  position: fixed;
  top: calc(var(--_y) - 24px);
  left: clamp(8px, var(--_x) - 40px, 100vw - var(--_width) - 8px);
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  max-width: var(--_width);
  padding: 10px 14px;
  transform: translateY(-100%);
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  pointer-events: none; /* the row below it is the target */
}

.file-tree-lifted :deep(svg) {
  flex: none;
  width: 18px;
  height: 18px;
  fill: var(--menu-icon-color);
}

.file-tree-lifted__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Touch screens: there is no hover to show the actions on, so they always show. Larger,
   for fingers. */
@media (hover: none) {
  .file-tree__row {
    padding: 12px 0;
    /* Holding a row lifts it: no selected text, and no preview of the link on iOS. */
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .file-tree__row .file-tree__label,
  .file-tree__row:hover .file-tree__label,
  .file-tree__row.is-menu-open .file-tree__label {
    margin-right: 44px;
  }

  .file-tree__actions {
    display: inline-flex;
    right: 0;
    width: 44px;
    height: 100%;
    padding: 0;
    box-sizing: border-box;
  }

  .file-tree__actions svg {
    fill: var(--sidebar-item-icon-color);
  }

  /* A parent page shows its chevron instead of its icon, as that is what a tap on it does. */
  .file-tree__icon--toggle .file-tree__icon-main {
    opacity: 0;
  }

  .file-tree__icon--toggle .file-tree__icon-hover {
    opacity: 1;
    transform: none;
  }

  /* The icon's tap area: the whole height of the row, up to the title. */
  .file-tree__icon::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 38px;
  }
}
</style>
