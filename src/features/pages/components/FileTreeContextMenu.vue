<!--
Single, app-level context menu for file-tree nodes. Mounted once (in the
Sidebar); it reads the shared open-menu state from `useFileTreeContextMenu` and
renders itself teleported to <body>, positioned at the kebab button that opened
it or at the cursor for a right-click on a row. A right-click on empty sidebar
space opens it without a page (the root menu): then it only holds "Add page",
"Add canvas" and "Import Markdown", which add at the top of the tree.
Holds structural/navigation actions only. Title and icon are edited in the
editor header (meta.json is their source of truth). Rows in the sidebar's
Favourites and Recents sections open this menu too.
-->

<script setup lang="ts">
import { watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useFileTreeContextMenu } from '@/features/pages/composables/useFileTreeContextMenu'
import { useFileTreeCollapse } from '@/features/pages/composables/useFileTreeCollapse'
import { useDeletePage } from '@/features/pages/composables/useDeletePage'
import { useFavouritesStore } from '@/features/pages/stores/useFavouritesStore'
import { useFilesStore } from '@/features/pages/stores/useFileStore'
import { useTabsStore } from '@/features/pages/stores/useTabsStore'
import { revealPageInExplorer } from '@/features/pages/persistence'
import PageIcon from '@/features/pages/components/PageIcon.vue'
import type { PageType } from '@/features/pages/model/types'
import { useI18n } from 'vue-i18n'
import { isMacOS } from '@/shared/platform'

const { t } = useI18n()

// `importMarkdown` asks to import Markdown files as children of the page with that
// uuid, or at the tree's root (null). The note editor does the importing, which this
// feature can't reach, so the app passes it on (see Sidebar).
const emit = defineEmits<{ importMarkdown: [parentUuid: string | null] }>()

// macOS calls its file manager Finder; elsewhere it's the file explorer.
const mac = isMacOS()

const { state, close } = useFileTreeContextMenu()
const { expand } = useFileTreeCollapse()
const deletePage = useDeletePage()
const filesStore = useFilesStore()
const favouritesStore = useFavouritesStore()
const tabsStore = useTabsStore()
const router = useRouter()

// Title and icon are edited in the editor header (meta.json is their source of
// truth), not here, so this menu only holds structural/navigation actions.

// Create a new page as a child of the current page, or at the tree root from the
// root menu. Close right away (which clears state.node, so keep the parent's
// uuid), then once the page exists expand the parent so it's visible and switch
// the editor to it.
async function createChild(type: PageType) {
  if (state.root) {
    close()
    const page = await filesStore.addPageAtRoot(type)
    if (page) router.push(`/edit-file/${page.uuid}`)
    return
  }
  if (!state.node) return
  const parentUuid = state.node.uuid
  close()
  const child = await filesStore.addChildPage(parentUuid, type)
  if (!child) return
  expand(parentUuid)
  router.push(`/edit-file/${child.uuid}`)
}

function importMarkdown() {
  const parentUuid = state.root ? null : state.node?.uuid ?? null
  close()
  emit('importMarkdown', parentUuid)
}

function openInNewTab() {
  if (!state.node) return
  void tabsStore.openPage(state.node.uuid)
  close()
}

function deleteNode() {
  if (!state.node) return
  void deletePage(state.node.uuid)
  close()
}

// Add the page to the sidebar's Favourites, or remove it when it's one already.
function toggleFavourite() {
  if (!state.node) return
  favouritesStore.toggle(state.node.uuid)
  close()
}

// Open the page's folder (notes/<uuid>/) in the OS file explorer, highlighting
// its content.json. Outside Tauri it says this needs the desktop app; the reveal is
// best-effort, so we close the menu regardless.
function revealInExplorer() {
  if (!state.node) return
  void revealPageInExplorer(state.node.uuid)
  close()
}

// Whenever the menu opens, refine its position once it has rendered (so we know
// its size). Prefer opening down-right from the anchor's top-left; if that
// overflows, flip the menu's bottom/right to the anchor's bottom/right, then
// clamp to an 8px viewport margin as a final guard. The anchor (a new object on
// every open) is watched too, so right-clicking the same row again at another
// spot re-fits the menu even though the node didn't change.
watch(
  () => [state.node, state.root, state.anchor] as const,
  ([node, root]) => {
    if (node || root) nextTick(fitInViewport)
  },
)

function fitInViewport() {
  const el = document.querySelector<HTMLElement>('.file-tree-menu')
  if (!el) return
  const { width, height } = el.getBoundingClientRect()
  const margin = 8
  const vw = window.innerWidth
  const vh = window.innerHeight
  const a = state.anchor

  let left = a.left
  if (left + width > vw - margin) left = a.right - width
  left = Math.max(margin, Math.min(left, vw - margin - width))

  let top = a.top
  if (top + height > vh - margin) top = a.bottom - height
  top = Math.max(margin, Math.min(top, vh - margin - height))

  state.top = top
  state.left = left
}

// Close on any click/scroll outside, or Escape. The trigger button and the menu
// itself stopPropagation, so any click reaching the document is "outside".
// Scroll uses capture phase so scrolls inside the sidebar (which don't bubble)
// are caught too. The menu is fixed-positioned and detaches on any scroll.
const onDocClick = () => close()
// Close when the page/sidebar scrolls (the menu is fixed and would detach), but
// NOT when the scroll happens inside the menu itself. The emoji picker has its
// own scrollable list. Scroll events don't bubble, so capture catches nested
// scrolls too; event.target is the element that actually scrolled.
const onScroll = (event: Event) => {
  const menuEl = document.querySelector('.file-tree-menu')
  if (menuEl && event.target instanceof Node && menuEl.contains(event.target)) return
  close()
}
const onKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') close()
}

// Any right-click closes the menu too (it doesn't fire `click`). Capture phase, so
// it runs before a tree row (or the note editor) opens a menu for the same click:
// only one menu is ever open. A right-click on the menu itself is ignored.
const onDocContextMenu = (event: MouseEvent) => {
  const menuEl = document.querySelector('.file-tree-menu')
  if (menuEl && event.target instanceof Node && menuEl.contains(event.target)) return
  close()
}

onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('contextmenu', onDocContextMenu, true)
  document.addEventListener('keydown', onKeydown)
  document.addEventListener('scroll', onScroll, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('contextmenu', onDocContextMenu, true)
  document.removeEventListener('keydown', onKeydown)
  document.removeEventListener('scroll', onScroll, true)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.node || state.root"
      class="file-tree-menu"
      :style="{ top: `${state.top}px`, left: `${state.left}px` }"
      @click.stop
      @contextmenu.prevent.stop
    >

      <!-- Add a child page -->
      <button type="button" class="file-tree-menu__item" @click.prevent="createChild('note')">
        <span class="file-tree-menu__icon">
          <!-- <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h360v80H200v560h560v-360h80v360q0 33-23.5 56.5T760-120H200Zm120-160v-80h320v80H320Zm0-120v-80h320v80H320Zm0-120v-80h320v80H320Zm360-80v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80Z"/></svg> -->
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M11,18h2V15h3V13H13V10H11v3H8v2h3v3ZM6,22q-0.82,0-1.41-0.59T4,20V4Q4,3.17 4.59,2.59T6,2h8l6,6V20q0,0.82-0.59,1.41T18,22H6ZM13,9V4H6V20H18V9H13ZM6,4V9V4V9V20V4Z"/></svg>
        </span>
        <span class="file-tree-menu__label">{{ t('pages.contextMenu.addPage') }}</span>
      </button>

      <!-- Add a child whiteboard -->
      <button type="button" class="file-tree-menu__item" @click.prevent="createChild('whiteboard')">
        <span class="file-tree-menu__icon">
          <PageIcon type="whiteboard" width="18" height="18" />
        </span>
        <span class="file-tree-menu__label">{{ t('pages.contextMenu.addCanvas') }}</span>
      </button>

      <div class="file-tree-menu__divider"></div>

      <!-- Import Markdown files as children, or at the root from the root menu -->
      <button type="button" class="file-tree-menu__item" @click.prevent="importMarkdown">
        <span class="file-tree-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M11,16V7.85l-2.6,2.6L7,9l5-5l5,5l-1.4,1.45L13,7.85V16H11ZM6,20q-0.82,0-1.41-0.59T4,18V15H6v3H18V15h2v3q0,0.82-0.59,1.41T18,20H6Z"/></svg>
        </span>
        <span class="file-tree-menu__label">{{ t('pages.contextMenu.importMarkdown') }}</span>
      </button>

      <!-- The rest act on a page, so the root menu leaves them out. -->
      <template v-if="state.node">

      <div class="file-tree-menu__divider"></div>

      <!-- Open in a new tab -->
      <button type="button" class="file-tree-menu__item" @click.prevent="openInNewTab">
        <span class="file-tree-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h280v80H200v560h560v-280h80v280q0 33-23.5 56.5T760-120H200Zm188-212-56-56 372-372H560v-80h280v280h-80v-144L388-332Z"/></svg>
        </span>
        <span class="file-tree-menu__label">{{ t('pages.contextMenu.openInNewTab') }}</span>
      </button>

      <!-- <div class="file-tree-menu__divider"></div> -->

      <!-- Add to / remove from favourites -->
      <button type="button" class="file-tree-menu__item" @click.prevent="toggleFavourite">
        <span class="file-tree-menu__icon">
          <svg v-if="favouritesStore.isFavourite(state.node.uuid)" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M17,3V5H16v8.17l-2-2V5H10V7.18L7.83,5L7,4.17V3H17ZM12,23l-1-1V16H6V14l2-2V10.85L1.4,4.2L2.8,2.8L21.2,21.2l-1.45,1.4L13.15,16H13v6l-1,1ZM8.85,14h2.3l-1.1-1.1L10,12.85L8.85,14ZM12,9.17ZM10.05,12.9Z"/></svg>
          <svg v-else xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M16,12l2,2v2H13v6l-1,1l-1-1V16H6V14l2-2V5H7V3H17V5H16v7ZM8.85,14h6.3L14,12.85V5H10v7.85L8.85,14ZM12,14Z"/></svg>
          <!-- <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8.85,16.83L12,14.93l3.15,1.93l-0.82-3.6l2.78-2.4l-3.65-0.33L12,7.13L10.55,10.5L6.9,10.83l2.78,2.43L8.85,16.83ZM5.83,21l1.63-7.03L2,9.25L9.2,8.63L12,2l2.8,6.63L22,9.25l-5.45,4.72L18.18,21L12,17.27L5.83,21ZM12,12.25Z"/></svg> -->
        </span>
        <span class="file-tree-menu__label">{{ t(favouritesStore.isFavourite(state.node.uuid) ? 'pages.contextMenu.removeFavourite' : 'pages.contextMenu.addFavourite') }}</span>
      </button>
      
      <!-- <div class="file-tree-menu__divider"></div> -->

      <!-- Open on disk -->
      <button type="button" class="file-tree-menu__item" @click.prevent="revealInExplorer">
        <span class="file-tree-menu__icon">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-800v241-1 400-640 200-200Zm0 720q-33 0-56.5-23.5T120-160v-640q0-33 23.5-56.5T200-880h320l240 240v100q-19-8-39-12.5t-41-6.5v-41H480v-200H200v640h241q16 24 36 44.5T521-80H200Zm531-149q29-29 29-71t-29-71q-29-29-71-29t-71 29q-29 29-29 71t29 71q29 29 71 29t71-29ZM864-40 756-148q-21 14-45.5 21t-50.5 7q-75 0-127.5-52.5T480-300q0-75 52.5-127.5T660-480q75 0 127.5 52.5T840-300q0 26-7 50.5T812-204L920-96l-56 56Z"/></svg>
        </span>
        <span class="file-tree-menu__label">{{ t(mac ? 'pages.contextMenu.revealFinder' : 'pages.contextMenu.revealExplorer') }}</span>
      </button>

      <div class="file-tree-menu__divider"></div>

      <!-- Delete (files + folders) -->
      <button type="button" class="file-tree-menu__item danger" @click.prevent="deleteNode">
        <span class="file-tree-menu__icon danger">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></svg>
        </span>
        <span class="file-tree-menu__label">{{ t('common.delete') }}</span>
      </button>

      </template>

    </div>
  </Teleport>
</template>

<style scoped>
/* Fixed + teleported to <body>: positioned by inline top/left (resolved from the
   button's viewport rect) so it overlaps the page rather than being clipped by
   the sidebar's overflow. High z-index keeps it above the editor. */
.file-tree-menu {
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

.file-tree-menu__divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}

/* ------------------------------------------------------------------------------------
Button
------------------------------------------------------------------------------------ */

/* One action row: icon + label */
.file-tree-menu__item {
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

  /* Ease the hover highlight in/out instead of snapping instantly (matches the
     editor bubble menu). */
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.file-tree-menu__item:hover {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.file-tree-menu__icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color); /* muted; brightens with the row on hover (fill = currentColor) */
  transition-property: color; /* fade in step with the row's label */
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

.file-tree-menu__item:hover .file-tree-menu__icon {
  color: inherit;
}

/* Special colors for danger variant */

.file-tree-menu__item.danger,
.file-tree-menu__item.danger:hover,
.file-tree-menu__icon.danger {
  color: var(--menu-item-danger-text-color);
}

/* Larger, for fingers. */
@media (pointer: coarse) {
  .file-tree-menu__item {
    padding: 12px 10px;
  }
}
</style>
