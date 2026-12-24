<script setup lang="ts">
  import { computed, ref, watch } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useRouter } from 'vue-router';
  import { useI18n } from 'vue-i18n';
  import { FavouritePages, FileTree, FileTreeContextMenu, RecentPages, useFilesStore, useFileTreeCollapse, useFileTreeContextMenu, useSearchPages, type PageType } from '@/features/pages';
  import { importMarkdownFiles } from '@/features/editor-note';
  import { WorkspaceSwitcher } from '@/features/workspace';
  import { useSidebarPrefsStore } from '@/features/settings';
  import { useSidebarDrawer } from '@/app/layout/useSidebarDrawer';
  import { isTauri } from '@/shared/platform';
  import { openExternalUrl } from '@/shared/platform/openExternalUrl';
  import { DESKTOP_APP_URL } from '@/shared/repository';

  // The browser demo keeps its pages in memory only (see the notice above the footer).
  const browser = !isTauri()

  const filesStore = useFilesStore()
  const { pages } = storeToRefs(filesStore)

  // Collapsed: the sidebar folds into a narrow rail of icons: the quick actions
  // at the top, and Home, Settings and the toggle at the bottom. Saved in the
  // workspace's settings.
  const sidebarPrefs = useSidebarPrefsStore()
  const { favouritesCollapsed, recentsCollapsed, pagesCollapsed } = storeToRefs(sidebarPrefs)

  // On a narrow screen the sidebar is a drawer over the whole app, never the rail. The
  // title bar with the button that opened it is out of reach then, so the focus moves to
  // the button that closes it.
  const { isNarrow, isOpen: drawerOpen, close: closeDrawer } = useSidebarDrawer()
  const toggleButton = ref<HTMLButtonElement | null>(null)
  watch(drawerOpen, (open) => { if (open) toggleButton.value?.focus() }, { flush: 'post' })
  const collapsed = computed(() => sidebarPrefs.collapsed && !isNarrow.value)

  function toggleSidebar() {
    if (isNarrow.value) closeDrawer()
    else sidebarPrefs.toggleCollapsed()
  }

  const { t } = useI18n()
  const router = useRouter()
  const { open: openSearch } = useSearchPages()
  const treeMenu = useFileTreeContextMenu()

  // -----------------------------------------------------------------------
  // New page ("New page" and "New canvas" buttons)
  // -----------------------------------------------------------------------
  // Mirrors the file-tree header's add-page button (createNote): add a page at
  // the tree root and open it in the editor.
  async function createPage(type: PageType) {
    const node = await filesStore.addPageAtRoot(type)
    if (node) router.push(`/edit-file/${node.uuid}`)
  }

  // -----------------------------------------------------------------------
  // Import Markdown (the file tree's menu)
  // -----------------------------------------------------------------------
  // Makes a page of each picked file under `parentUuid` (or at the root), then shows
  // the parent open and the first new page in the editor.
  const { expand } = useFileTreeCollapse()
  async function importMarkdown(parentUuid: string | null) {
    const { pages: imported } = await importMarkdownFiles(parentUuid)
    if (imported.length === 0) return
    if (parentUuid) expand(parentUuid)
    router.push(`/edit-file/${imported[0].uuid}`)
  }

  // The search opens over the page, not over the drawer.
  function search() {
    closeDrawer()
    openSearch()
  }

  // -----------------------------------------------------------------------
  // Right-click on empty space
  // -----------------------------------------------------------------------
  // Opens the file tree's menu with only "Add page", "Add canvas" and "Import
  // Markdown", which add at the tree root. Page rows (in the tree, Favourites and
  // Recents) open the menu for their page; other controls (quick actions, the
  // footer) keep no menu at all.
  function onContextMenu(event: MouseEvent) {
    // The rail has no file tree to add pages to.
    if (collapsed.value) return
    const target = event.target as Element | null
    if (target?.closest('button, a, input, [role="button"], .workspace-menu')) return
    treeMenu.openRootAt(event)
  }
</script>

<template>
  <aside id="app-sidebar" class="sidebar" :class="{ 'sidebar--collapsed': collapsed, 'sidebar--open': drawerOpen }" @contextmenu="onContextMenu">

    <!-- --------------------------------------------------------------------
    Quick actions at the top
    --------------------------------------------------------------------- -->

    <!-- <p class="sidebar-section">Quick actions</p> -->

    <!-- Stays in place while the area below scrolls. -->
    <div class="sidebar-top">

      <div class="sidebar-quick-list">

        <!-- <button type="button" class="sidebar-quick" :aria-label="t('app.sidebar.newPage')" @click="createPage('note')">
          <svg class="sidebar-quick__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h360v80H200v560h560v-360h80v360q0 33-23.5 56.5T760-120H200Zm120-160v-80h320v80H320Zm0-120v-80h320v80H320Zm0-120v-80h320v80H320Zm360-80v-80h-80v-80h80v-80h80v80h80v80h-80v80h-80Z"/></svg>
          <span>{{ t('app.sidebar.newPage') }}</span>
        </button> -->
        <button type="button" class="sidebar-quick" :aria-label="t('app.sidebar.newPage')" @click="createPage('note')">
          <svg class="sidebar-quick__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M11,18h2V15h3V13H13V10H11v3H8v2h3v3ZM6,22q-0.82,0-1.41-0.59T4,20V4Q4,3.17 4.59,2.59T6,2h8l6,6V20q0,0.82-0.59,1.41T18,22H6ZM13,9V4H6V20H18V9H13ZM6,4V9V4V9V20V4Z"/></svg>
          <span>{{ t('app.sidebar.newPage') }}</span>
        </button>

        <button type="button" class="sidebar-quick" :aria-label="t('app.sidebar.newCanvas')" @click="createPage('whiteboard')">
          <svg class="sidebar-quick__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M12.48,16.83l8.38-8.38l-1.3-1.3l-8.38,8.38l1.3,1.3ZM5.95,19q-2.5-0.13-3.73-1.05T1,15.28q0-1.63 1.34-2.64t3.71-1.21q0.97-0.07 1.46-0.31Q8,10.88 8,10.45Q8,9.8 7.26,9.48T4.83,9L5,7Q7.58,7.2 8.79,8.04T10,10.45q0,1.32-0.96,2.07q-0.96,0.75-2.84,0.9q-1.6,0.13-2.4,0.59T3,15.28q0,0.87 0.7,1.26T6.05,17l-0.1,2Zm7,0.18L8.83,15.05L18.38,5.5Q18.88,5 19.56,5t1.19,0.5L22.5,7.25Q23,7.75 23,8.44T22.5,9.63l-9.55,9.55ZM8.98,20q-0.42,0.1-0.75-0.23T8,19.02l0.83-3.97l4.13,4.13L8.98,20Z"/></svg>
          <span>{{ t('app.sidebar.newCanvas') }}</span>
        </button>

        <button type="button" class="sidebar-quick" :aria-label="t('app.sidebar.graph')" @click="router.push('/graph')">
          <svg class="sidebar-quick__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-80q-50 0-85-35t-35-85q0-5 .5-11t1.5-11l-83-47q-16 14-36 21.5t-43 7.5q-50 0-85-35t-35-85q0-50 35-85t85-35q24 0 45 9t38 25l119-60q-3-23 2.5-45t19.5-41l-34-52q-7 2-14.5 3t-15.5 1q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 20-6.5 38.5T456-688l35 52q8-2 15-3t15-1q17 0 32 4t29 12l66-54q-4-10-6-20.5t-2-21.5q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35q-17 0-32-4.5T699-617l-66 55q4 10 6 20.5t2 21.5q0 50-35 85t-85 35q-24 0-45.5-9T437-434l-118 59q2 9 1.5 18t-2.5 18l84 48q16-14 35.5-21.5T480-320q50 0 85 35t35 85q0 50-35 85t-85 35ZM200-320q17 0 28.5-11.5T240-360q0-17-11.5-28.5T200-400q-17 0-28.5 11.5T160-360q0 17 11.5 28.5T200-320Zm160-400q17 0 28.5-11.5T400-760q0-17-11.5-28.5T360-800q-17 0-28.5 11.5T320-760q0 17 11.5 28.5T360-720Zm120 560q17 0 28.5-11.5T520-200q0-17-11.5-28.5T480-240q-17 0-28.5 11.5T440-200q0 17 11.5 28.5T480-160Zm40-320q17 0 28.5-11.5T560-520q0-17-11.5-28.5T520-560q-17 0-28.5 11.5T480-520q0 17 11.5 28.5T520-480Zm240-200q17 0 28.5-11.5T800-720q0-17-11.5-28.5T760-760q-17 0-28.5 11.5T720-720q0 17 11.5 28.5T760-680Z"/></svg>
          <span>{{ t('app.sidebar.graph') }}</span>
        </button>

        <!-- Search: opens the page search over the editor. -->
        <button type="button" class="sidebar-quick" :aria-label="t('app.sidebar.search')" @click="search">
          <svg class="sidebar-quick__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M784-120 532-372q-30 24-69 38t-83 14q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l252 252-56 56ZM380-400q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>
          <span>{{ t('app.sidebar.search') }}</span>
        </button>

        <button type="button" class="sidebar-quick" :aria-label="t('app.sidebar.templates')" @click="router.push('/templates')">
          <svg class="sidebar-quick__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M16.65,13L11,7.35L16.65,1.7L22.3,7.35L16.65,13ZM3,11V3h8v8H3ZM13,21V13h8v8H13ZM3,21V13h8v8H3ZM5,9H9V5H5V9Zm11.68,1.2L19.5,7.38L16.68,4.55L13.85,7.38l2.82,2.82ZM15,19h4V15H15v4ZM5,19H9V15H5v4ZM9,9Zm4.85-1.63ZM9,15Zm6,0Z"/></svg>
          <span>{{ t('app.sidebar.templates') }}</span>
        </button>

      </div>

    </div>

    <!-- --------------------------------------------------------------------
    Scroll area: the favourites, the recently opened pages and the file tree
    share one scrollbar, between the fixed buttons above and the fixed footer below.
    --------------------------------------------------------------------- -->

    <div v-show="!collapsed" class="sidebar-scroll">

      <!-- Favourite pages. Clicking its title collapses it (saved in the settings). -->
      <FavouritePages
        :section-collapsed="favouritesCollapsed"
        @toggle-section="sidebarPrefs.toggleFavouritesCollapsed()"
      />

      <!-- Recently opened pages. Clicking its title collapses it (saved in the settings). -->
      <RecentPages
        :section-collapsed="recentsCollapsed"
        @toggle-section="sidebarPrefs.toggleRecentsCollapsed()"
      />

      <!-- Filetree. Clicking its title collapses it (saved in the settings). -->
      <nav class="sidebar-nav">
        <FileTree
          :nodes="pages"
          root
          :section-collapsed="pagesCollapsed"
          @toggle-section="sidebarPrefs.togglePagesCollapsed()"
        />
      </nav>

    </div>

    <!-- --------------------------------------------------------------------
    Browser demo notice: pages live only in memory there and are gone on reload,
    so it says so for good, with a link to get the desktop app. Not in the rail.
    --------------------------------------------------------------------- -->

    <div v-if="browser && !collapsed" class="sidebar-notice" role="note">
      <p class="sidebar-notice__text">{{ t('app.sidebar.browserNotice') }}</p>
      <button type="button" class="sidebar-notice__action" @click="openExternalUrl(DESKTOP_APP_URL)">
        {{ t('shared.toast.getDesktopApp') }}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/></svg>
      </button>
    </div>

    <!-- --------------------------------------------------------------------
    Footer
    --------------------------------------------------------------------- -->
    
    <footer class="sidebar-footer">

      <!-- Button home -->
      <RouterLink to="/" class="sidebar-footer__btn" :aria-label="t('app.sidebar.home')">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M240-200h120v-240h240v240h120v-360L480-740 240-560v360Zm-80 80v-480l320-240 320 240v480H520v-240h-80v240H160Zm320-350Z"/></svg>
      </RouterLink>

      <!-- Button settings -->
      <RouterLink to="/preferences" class="sidebar-footer__btn" :aria-label="t('app.sidebar.settings')">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="m370-80-16-128q-13-5-24.5-12T307-235l-119 50L78-375l103-78q-1-7-1-13.5v-27q0-6.5 1-13.5L78-585l110-190 119 50q11-8 23-15t24-12l16-128h220l16 128q13 5 24.5 12t22.5 15l119-50 110 190-103 78q1 7 1 13.5v27q0 6.5-2 13.5l103 78-110 190-118-50q-11 8-23 15t-24 12L590-80H370Zm70-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z"/></svg>
      </RouterLink>
      <!-- <RouterLink to="/preferences" class="sidebar-footer__btn" :aria-label="t('app.sidebar.settings')">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M11,21V15h2v2h8v2H13v2H11ZM3,19V17H9v2H3Zm4-4V13H3V11H7V9H9v6H7Zm4-2V11H21v2H11Zm4-4V3h2V5h4V7H17V9H15ZM3,7V5H13V7H3Z"/></svg>
      </RouterLink> -->

      <!-- Workspace switcher, taking the free width (not in the rail) -->
      <WorkspaceSwitcher v-show="!collapsed" />

      <!-- Button for toggling the sidebar. The arrow points left to collapse and
           is mirrored to point right when collapsed. -->
      <button
        ref="toggleButton"
        type="button"
        class="sidebar-footer__btn sidebar-footer__toggle"
        :aria-label="collapsed ? t('app.sidebar.expand') : t('app.sidebar.collapse')"
        :aria-expanded="!collapsed"
        @click="toggleSidebar"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M11.5,16V8l-4,4l4,4ZM5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3H19q0.83,0 1.41,0.59T21,5V19q0,0.82-0.59,1.41T19,21H5Zm11-2h3V5H16V19Zm-2,0V5H5V19h9Zm2,0h3H16Z"/></svg>
      </button>

    </footer>

    <!-- Single shared context menu for all file-tree rows (teleports to body). -->
    <FileTreeContextMenu @import-markdown="importMarkdown" />

  </aside>
</template>

<style scoped>
  /* ------------------------------------------------------------------------------------
  Layout
  ------------------------------------------------------------------------------------ */

  * {
    box-sizing: border-box;
  }

  .sidebar {
    width: var(--sidebar-width);
    min-width: var(--sidebar-width);

    padding-left: 10px;
    padding-right: 10px;

    flex-shrink: 0;

    /* Column so the footer can be pinned to the bottom while the nav scrolls. */
    display: flex;
    flex-direction: column;
    height: 100%;

    background: var(--sidebar-background);
  }

  /* The quick-action buttons stay at the top while the area below scrolls. */
  .sidebar-top {
    flex-shrink: 0;
    padding-top: 18px;
    padding-bottom: 18px;
  }

  /* The first section starts flush with the scroll area; the fixed gap above
     replaces its own. */
  .sidebar-scroll > :first-child :deep(.page-list__title) {
    margin-top: 0;
  }

  .sidebar-scroll > .sidebar-nav:first-child :deep(.file-tree-header) {
    padding-top: 0;
  }

  /* The page lists and the file tree scroll together in the free height, so
     the buttons above and the footer below stay in place. */
  .sidebar-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    /* Only vertical scrolling. Setting overflow-y alone makes overflow-x compute
       to `auto`, which shows a horizontal scrollbar on the row hover nudge
       (transform: translateX(var(--sidebar-item-offset-hover))). Nothing here scrolls sideways (labels
       ellipsize), so clip the x-axis. */
    overflow-x: hidden;
    /* Reach into the sidebar's right padding, so the scrollbar sits at the
       sidebar's edge and the rows keep the width of the buttons above. The
       gutter is kept even when nothing overflows: without it, a short list has
       no scrollbar and its rows run into the padding, past the buttons. */
    margin-right: -10px;
    scrollbar-gutter: stable;
  }

  /* ------------------------------------------------------------------------------------
  Scrollbar (WebKit / Chromium for the Tauri WebView). The gutter is always kept
  free so rows don't shift; the thumb only shows while the cursor is over the
  scroll area.
  ------------------------------------------------------------------------------------ */

  .sidebar-scroll::-webkit-scrollbar {
    width: 8px;              /* thickness of the vertical bar */
  }

  .sidebar-scroll::-webkit-scrollbar-track {
    background: transparent;  /* blend the gutter into the sidebar */
  }

  .sidebar-scroll::-webkit-scrollbar-thumb {
    background: transparent;  /* hidden until the area is hovered */
    border-radius: var(--radius-sm);
    /* Transparent border shrinks the visible thumb and pads it off the edge. */
    border: 2px solid transparent;
    background-clip: content-box;
  }

  .sidebar-scroll:hover::-webkit-scrollbar-thumb {
    background: var(--scrollbar-thumb-background);  /* the draggable handle */
    background-clip: content-box;
  }

  .sidebar-scroll:hover::-webkit-scrollbar-thumb:hover {
    background: var(--scrollbar-thumb-background-hover);
    background-clip: content-box;
  }

  /* Touch screens draw their scrollbar over the content and keep no gutter for it, so
     the rows would run to the sidebar's edge. They end at its padding instead, which is
     where the gutter ends them elsewhere. */
  @media (pointer: coarse) {
    .sidebar-scroll {
      margin-right: 0;
      scrollbar-gutter: auto;
    }

    .sidebar-scroll::-webkit-scrollbar {
      width: 0;
    }
  }

  /* ------------------------------------------------------------------------------------
  Top: Quick action buttons
  ------------------------------------------------------------------------------------ */

  /* The quick actions share the page rows' geometry (PageList, FileTree), so the
     whole sidebar reads as one list: 30px rows, icon at 8px, label 8px after it. */
  .sidebar-quick-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .sidebar-quick {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 34px;
    padding: 0 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    font-family: inherit;
    font-weight: 500;
    color: var(--sidebar-item-text-color);
    font-size: var(--font-size-md);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    transition-property: background-color, color, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .sidebar-quick:hover {
    background: var(--sidebar-item-background-hover);
    color: var(--sidebar-item-text-color-hover);
    transform: translateX(var(--sidebar-item-offset-hover));
  }

  .sidebar-quick > span {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .sidebar-quick__icon {
    flex: none;
    width: 18px;
    height: 18px;
    fill: var(--sidebar-item-icon-color);
    transition: fill var(--transition-duration) var(--transition-timing-function);
  }

  .sidebar-quick:hover .sidebar-quick__icon {
    fill: var(--sidebar-item-icon-color-hover);
  }

  /* ------------------------------------------------------------------------------------
  Footer (settings)
  ------------------------------------------------------------------------------------ */

  /* Home and Settings, then the workspace switcher in the free width, then the toggle. */
  /* ------------------------------------------------------------------------------------
  Browser demo notice, above the footer. Its button looks like the toast's (Toast.vue).
  ------------------------------------------------------------------------------------ */

  .sidebar-notice {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    margin: 12px 0;
    padding: 12px;
    border-radius: var(--radius-sm);    /* As the page rows (PageList, FileTree) */
    background: var(--sidebar-item-background-selected);
  }

  .sidebar-notice__text {
    margin: 0;
    color: var(--sidebar-item-text-color);
    font-size: var(--font-size-sm);
    line-height: 1.5;
  }

  .sidebar-notice__action {
    position: relative;       /* anchors the hover bridge below */
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius-sm);
    /* background: var(--button-primary-background); */
    background: var(--sidebar-item-background-selected, 40%);
    color: var(--button-primary-text-color);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    cursor: pointer;
    transition-property: background-color, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .sidebar-notice__action svg {
    flex: none;
    width: 1.1em;
    height: 1.1em;
    fill: currentColor;
  }

  .sidebar-notice__action:hover {
    /* background: var(--button-primary-background-hover); */
    transform: translateY(calc(-1 * var(--settings-theme-button-offset-hover)));
  }

  /* Fills the gap the lift opens under the button, so a cursor on its bottom edge
     doesn't fall off it and make the hover flicker. */
  .sidebar-notice__action:hover::after {
    content: '';
    position: absolute;
    inset: 100% 0 calc(-1 * var(--settings-theme-button-offset-hover));
  }

  .sidebar-notice__action:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }

  .sidebar-footer {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
    padding: 8px 0;
    border-top: 1px solid var(--sidebar-footer-border-color);
  }

  .sidebar-footer__btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    padding: 6px;
    border-radius: var(--radius-sm);
    color: var(--sidebar-footer-button-text-color);
    text-decoration: none;
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .sidebar-footer__btn:hover {
    background: var(--sidebar-item-background-hover);
    color: var(--sidebar-item-text-color-hover);
  }

  .sidebar-footer__btn svg {
    display: block;
    width: 20px;
    height: 20px;
    fill: currentColor;
  }

  /* A <button>, unlike the RouterLinks beside it: drop the browser's button look. */
  .sidebar-footer__toggle {
    border: none;
    background: none;
    font: inherit;
  }

  /* ------------------------------------------------------------------------------------
  Collapsed: a narrow rail of icons. The quick actions stay at the top without
  their labels; Home, Settings and the toggle are stacked at the bottom, where the
  footer sits when expanded.
  ------------------------------------------------------------------------------------ */

  .sidebar--collapsed {
    width: var(--sidebar-width-collapsed);
    min-width: var(--sidebar-width-collapsed);
  }

  /* The quick actions take the footer buttons' shape, so the rail reads as one
     column of equal buttons. */
  .sidebar--collapsed .sidebar-quick {
    justify-content: center;
    height: auto;
    padding: 6px;
  }

  /* No slide on hover: the rail has no room for it. */
  .sidebar--collapsed .sidebar-quick:hover {
    transform: none;
  }

  .sidebar--collapsed .sidebar-quick > span {
    display: none;
  }

  .sidebar--collapsed .sidebar-quick__icon {
    width: 20px;
    height: 20px;
  }

  .sidebar--collapsed .sidebar-footer {
    flex-direction: column;
    align-items: center;
    gap: 2px;
    border-top: none;
    /* The scroll area above is hidden, so push the buttons to the bottom. */
    margin-top: auto;
  }

  .sidebar--collapsed .sidebar-footer__toggle svg {
    transform: scaleX(-1);
  }

  /* ------------------------------------------------------------------------------------
  Narrow screens: a drawer over the whole app, title bar included, which is where it is
  opened from (see useSidebarDrawer).
  ------------------------------------------------------------------------------------ */

  @media (max-width: 719.98px) {
    .sidebar {
      position: fixed;
      inset: 0;
      z-index: 60; /* above everything in the page (its loading overlay is at 50) */
      width: auto;
      min-width: 0;
      height: auto;
      /* Clear of a phone's notch and rounded corners, as the app behind it is (App.vue). */
      padding:
        calc(10px + env(safe-area-inset-top))
        calc(10px + env(safe-area-inset-right))
        env(safe-area-inset-bottom)
        calc(10px + env(safe-area-inset-left));
      /* Hidden and not only moved away, so that nothing in it can be focused. */
      visibility: hidden;
      transform: translateX(-100%);
      transition-property: transform, visibility;
      transition-duration: var(--transition-duration);
      transition-timing-function: var(--transition-timing-function);
    }

    .sidebar--open {
      visibility: visible;
      transform: none;
      transition-property: transform; /* visible at once, so it can take the focus */
    }

    /* Large enough for a finger. */
    .sidebar-quick {
      height: 44px;
    }

    .sidebar-footer__btn {
      padding: 12px;
    }
  }

  @media (max-width: 719.98px) and (prefers-reduced-motion: reduce) {
    .sidebar {
      transition: none;
    }
  }
</style>
