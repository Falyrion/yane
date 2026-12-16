<!--
Custom window title bar. The chrome differs per platform:

  - Windows / Linux: native decorations are off (decorations:false), so this bar
    draws its own minimize / maximize / close controls on the right, Windows-style.
  - macOS: the window keeps native decorations with titleBarStyle "Overlay" (see
    tauri.macos.conf.json), so the real traffic-light buttons float at the top-left
    over the content. Here the bar is ONLY a drag strip, padded on the left to clear
    those buttons. Drawing fake controls would look wrong next to the real ones.

The bar itself is a drag region (`data-tauri-drag-region`) so the window can be
moved by dragging it. The open tabs sit in it (see TabStrip.vue), and the rest of it
stays free for dragging. Outside Tauri (the browser demo) there is no window to
control, so the controls are hidden and the bar only holds the tabs.

On a narrow screen it is the only bar: the button that opens the sidebar (see
useSidebarDrawer), the page's own title and menu (see TopBar.vue and pageBar.ts), and the
button that lists the tabs (see TabList.vue).
-->

<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { pageBarTarget } from '@/shared/pageBar'
import { isTauri, isMacOS } from '@/shared/platform'
import TabList from '@/app/layout/tabs/TabList.vue'
import TabStrip from '@/app/layout/tabs/TabStrip.vue'
import { useSidebarDrawer } from '@/app/layout/useSidebarDrawer'
import { useTabItems } from '@/app/layout/tabs/useTabItems'
import { useTabShortcuts } from '@/app/layout/tabs/useTabShortcuts'
import { useTabsStore } from '@/features/pages'
import { useSidebarPrefsStore } from '@/features/settings'
import Logo from '@/shared/ui/Logo.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// `tabs` is set once the workspace has loaded, as the tabs are part of it.
const props = defineProps<{ tabs: boolean }>()

// The welcome page is outside any workspace, so it has no tabs.
const route = useRoute()
const showTabs = computed(() => props.tabs && route.path !== '/welcome')
useTabShortcuts(() => showTabs.value)

// The tabs start above the page, next to the sidebar.
const sidebarPrefs = useSidebarPrefsStore()

// On a narrow screen the sidebar is a drawer over the whole app, opened from here. Escape
// closes it. Not while a dialog is open, as Escape is meant for that.
const { isNarrow, isOpen: drawerOpen, open: openDrawer, close: closeDrawer } = useSidebarDrawer()
const menuButton = ref<HTMLButtonElement | null>(null)

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !drawerOpen.value || document.querySelector('dialog[open]')) return
  closeDrawer()
}
onMounted(() => document.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

// Closing it gives the focus back to the button, unless it has gone somewhere else already.
watch(drawerOpen, (open) => {
  const focused = document.activeElement
  if (!open && (!focused || focused === document.body || focused.closest('#app-sidebar'))) menuButton.value?.focus()
}, { flush: 'post' })

// On a narrow screen, where an open page's bar goes. A view without one, such as the home
// page, has its name shown there instead.
const pageBarEl = ref<HTMLElement | null>(null)
watch(pageBarEl, (el) => { pageBarTarget.value = el }, { flush: 'sync' })

const tabsStore = useTabsStore()
const tabItems = useTabItems()
const viewTitle = computed(() => tabItems.value.find(({ id }) => id === tabsStore.activeId)?.title)

// The empty part of the bar, up to the window controls. A tab can be dragged over it.
const emptyEl = ref<HTMLElement | null>(null)
const emptyRight = () => emptyEl.value?.getBoundingClientRect().right ?? 0

// On macOS the OS draws the window controls (traffic lights); everywhere else we
// render our own set. A browser on a Mac has neither.
const mac = isTauri() && isMacOS()

// Reflects the window's maximized state so the middle button can swap between the
// "maximize" and "restore" glyphs.
const isMaximized = ref(false)

// Cleanup for the resize listener set up in onMounted.
let unlisten: (() => void) | undefined

// The Tauri window handle, or null in the browser (where there is no window API).
const appWindow = isTauri() ? getCurrentWindow() : null

function minimize() {
  appWindow?.minimize()
}

function toggleMaximize() {
  appWindow?.toggleMaximize()
}

function close() {
  appWindow?.close()
}

onMounted(async () => {
  // The custom controls (and their maximize/restore glyph) only exist off macOS.
  if (!appWindow || mac) return

  isMaximized.value = await appWindow.isMaximized()
  // Keep the glyph in sync when the user maximizes/restores by other means
  // (double-click, OS shortcuts, snap).
  unlisten = await appWindow.onResized(async () => {
    isMaximized.value = await appWindow.isMaximized()
  })
})

onBeforeUnmount(() => {
  unlisten?.()
})
</script>

<template>
  <!-- The open drawer covers the bar, so nothing in it can be focused meanwhile. -->
  <div class="titlebar" :class="{ 'titlebar--macos': mac }" :inert="drawerOpen" data-tauri-drag-region>
    <template v-if="showTabs && isNarrow">
      <button
        ref="menuButton"
        type="button"
        class="titlebar__menu"
        :aria-label="t('app.sidebar.expand')"
        :aria-expanded="drawerOpen"
        aria-controls="app-sidebar"
        @click="openDrawer"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M120-240v-80h720v80H120Zm0-200v-80h720v80H120Zm0-200v-80h720v80H120Z"/></svg>
      </button>

      <div ref="pageBarEl" class="titlebar__page" />
      <span class="titlebar__view">{{ viewTitle }}</span>
      <TabList class="titlebar__tab-list" />
    </template>

    <!-- The app's logo, over the sidebar while it is open full width. -->
    <span
      v-if="showTabs && !isNarrow && !sidebarPrefs.collapsed"
      class="titlebar__brand"
      data-tauri-drag-region
    ><Logo :label="t('app.titleBar.brand')" /></span>

    <TabStrip
      v-if="showTabs && !isNarrow"
      class="titlebar__tabs"
      :class="{ 'titlebar__tabs--rail': sidebarPrefs.collapsed }"
      :right-edge="emptyRight"
    />

    <!-- <span class="titlebar__title" data-tauri-drag-region>yane</span> -->
    <span ref="emptyEl" class="titlebar__title" data-tauri-drag-region></span>

    <!-- Native traffic lights handle the controls on macOS, so only render our own
         buttons off macOS, and only in the desktop app. -->
    <div v-if="!mac && appWindow" class="titlebar__controls">
      <button type="button" class="titlebar__btn" :aria-label="t('app.titleBar.minimize')" @click="minimize">
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5h10" /></svg>
      </button>

      <button
        type="button"
        class="titlebar__btn"
        :aria-label="isMaximized ? t('app.titleBar.restore') : t('app.titleBar.maximize')"
        @click="toggleMaximize"
      >
        <!-- Restore: two offset squares. Maximize: a single square. -->
        <svg v-if="isMaximized" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2.5 2.5V0.5h7v7h-2M0.5 2.5h7v7h-7z" />
        </svg>
        <svg v-else viewBox="0 0 10 10" aria-hidden="true">
          <rect x="0.5" y="0.5" width="9" height="9" rx="1" />

        </svg>
      </button>

      <button type="button" class="titlebar__btn titlebar__btn--close" :aria-label="t('app.titleBar.close')" @click="close">
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0l10 10M10 0L0 10" /></svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.titlebar {
  /* Above the editor's fixed overlays (the table controls, z-index 20), which follow
     a note's content as it scrolls up behind the bar. The same layer as TopBar, so
     menus (30 and up) still open over both. */
  position: relative;
  z-index: 25;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  /* height: 36px; */
  /* height: 38px; */
  height: 37px;
  /* Room on the left; the right edge is flush so the controls meet the corner. */
  padding-left: 12px;
  background: var(--titlebar-background);
  user-select: none;
}

/* macOS: leave room on the left for the native traffic lights and center the title
   the way macOS windows do. No controls sit on the right here. */
.titlebar--macos {
  padding-left: 78px;
}

/* From the window's edge to the page: the sidebar's width (see Sidebar.vue) less the
   bar's own padding, or on macOS at least clear of the traffic lights. */
.titlebar__tabs {
  margin-left: calc(var(--sidebar-width) - 12px);
}

.titlebar__tabs--rail {
  margin-left: calc(var(--sidebar-width-collapsed) - 12px);
}

.titlebar--macos .titlebar__tabs {
  margin-left: calc(var(--sidebar-width) - 78px);
}

.titlebar--macos .titlebar__tabs--rail {
  margin-left: 0;
}

/* The app's logo over the sidebar, in line with its search field (the sidebar's 10px
   padding). Out of the flow, so the tabs keep their place; on macOS it moves right
   of the traffic lights. Dragging it moves the window, as the empty bar does. */
.titlebar__brand {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 20px;
  display: flex;
  align-items: center;
  color: var(--titlebar-brand-text-color);
}

/* The logo's box reaches down to the bottom of the "y", so centring the box would set
   the letters high. Moved down by that much, the middle of the lowercase letters is the
   middle of the bar. Clicks go through to the span, which is the drag region. */
.titlebar__brand .yane-logo {
  height: 12px;
  transform: translateY(6px);
  pointer-events: none;
}

.titlebar--macos .titlebar__brand {
  left: 78px;
}

.titlebar__title {
  flex: 1;
  /* However many tabs are open, some of the bar is left to drag the window by. */
  min-width: 48px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--titlebar-title-text-color);
  font-size: var(--font-size-sm);
}

/* Centered, slightly recessed title matches the macOS window-title convention.
   The right padding balances the 78px traffic-light gutter so the text sits
   optically centered over the whole bar. */
.titlebar--macos .titlebar__title {
  text-align: center;
  padding-right: 78px;
}

.titlebar__controls {
  display: flex;
  align-items: stretch;
  height: 100%;
}

/* Window control buttons: full-height hit targets, flush to the top-right corner
   (classic Windows layout). They are NOT drag regions, so clicks register. */
.titlebar__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--titlebar-icon-color);
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.titlebar__btn:hover {
  background: var(--titlebar-button-background-hover);
  color: var(--titlebar-button-icon-color-hover);
}

.titlebar__btn--close:hover {
  background: var(--titlebar-close-button-background-hover);  /* Windows close-button red */
  color: var(--titlebar-close-button-icon-color-hover);
}

.titlebar__btn svg {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1;
}

/* Opens the sidebar on a narrow screen. */
.titlebar__menu {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 44px;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--titlebar-icon-color);
  cursor: pointer;
}

.titlebar__menu svg {
  width: 22px;
  height: 22px;
}

/* Takes no part in the layout itself: the page's title and menu are laid out with the
   bar's own buttons, which come between the two. */
.titlebar__page {
  display: contents;
}

.titlebar__view {
  flex: 1;
  min-width: 0;
  padding: 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--top-bar-breadcrumb-text-color-selected);
  font-size: var(--font-size-md);
  font-weight: 600;
}

.titlebar__page:has(.top-bar) + .titlebar__view {
  display: none;
}

/* Before the page's menu, which TopBar puts at 2. */
.titlebar__tab-list {
  order: 1;
}

/* ------------------------------------------------------------------------------------
Narrow screens: one bar, in the colour of the page below it, and no window to drag
------------------------------------------------------------------------------------ */

@media (max-width: 719.98px) {
  .titlebar {
    height: 44px;
    padding-left: 0;
    background: var(--top-bar-background);
  }

  .titlebar__title {
    display: none;
  }
}
</style>
