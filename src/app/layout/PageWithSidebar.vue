<script setup>
  import { computed, onBeforeUnmount, ref, watch } from 'vue';
  import { useRoute, useRouter } from 'vue-router';
  import Sidebar from '@/app/layout/Sidebar.vue';
  import { useSidebarDrawer } from '@/app/layout/useSidebarDrawer';
  import { useTabsStore } from '@/features/pages';
  import { useSidebarPrefsStore } from '@/features/settings';
  import { UpdateToast } from '@/features/updates';
  import { TemplateSavedToast } from '@/features/templates';
  import { WorkspaceLocationToast } from '@/features/workspace';
  import { isMacOS, isTauri } from '@/shared/platform';
  import { DesktopOnlyToast } from '@/shared/ui/toast';

  // Every view scrolls in the same pane, so a different one starts at its top. Pages
  // share one view, and a note sets its own position (see EditFile).
  const route = useRoute()
  const pane = ref(null)
  watch(() => route.matched.at(-1), () => { if (pane.value) pane.value.scrollTop = 0 }, { flush: 'post' })

  // On a narrow screen the sidebar covers the app, so it closes once something was picked
  // in it. A guard rather than a watcher, as it also runs for the page that is already open.
  const { isOpen: drawerOpen, close: closeDrawer } = useSidebarDrawer()
  onBeforeUnmount(useRouter().afterEach(closeDrawer))

  // The first tab starts at the page's left edge (see TabStrip.vue). While it is open it
  // runs straight down into the page, which has no rounded corner there. Not on macOS with
  // the sidebar collapsed, where the tabs start right of the traffic lights instead.
  const tabsStore = useTabsStore()
  const sidebarPrefs = useSidebarPrefsStore()
  const mac = isTauri() && isMacOS()
  const joinsFirstTab = computed(() => tabsStore.tabs[0]?.id === tabsStore.activeId && !(mac && sidebarPrefs.collapsed))
</script>

<template>
  <div class="layout">
    <Sidebar />

    <main ref="pane" class="main-content" :class="{ 'main-content--joined': joinsFirstTab }" :inert="drawerOpen">
      
      <!-- Router view to currently active site -->
      <router-view />

      <!-- Toasts -->
      <UpdateToast />
      <TemplateSavedToast />
      <DesktopOnlyToast />
      <WorkspaceLocationToast />

    </main>
    
  </div>
</template>

<style scoped>
  .layout {
    display: flex;
    height: 100%;      /* Fill the app body (viewport minus the title bar) */
    overflow: hidden;  /* Scrolling happens inside each column instead */

    background: var(--sidebar-background);
  }

  .main-content {
    flex: 1;           /* Takes remaining width */
    min-width: 0;      /* Prevents content from pushing the width wider than screen */
    display: flex;     /* Optional: allows child components to fill height easily */
    flex-direction: column;
    overflow-y: auto;  /* Editor scrolls independently of the sidebar */
    position: relative; /* Containing block for the editor's loading overlay (EditFile) */

    border-top-left-radius: 14px;
  }

  .main-content--joined {
    border-top-left-radius: 0;
  }

  /* Narrow screens: no sidebar beside the page for its corner to curve away from. */
  @media (max-width: 719.98px) {
    .main-content {
      border-top-left-radius: 0;
    }
  }

  /* ------------------------------------------------------------------------------------
  Scrollbar (WebKit / Chromium / Tauri WebView)
  ------------------------------------------------------------------------------------ */

  .main-content::-webkit-scrollbar {
    width: 12px;              /* thickness of the vertical bar */
  }

  .main-content::-webkit-scrollbar-track {
    background: transparent;  /* blend the gutter into the content */
  }

  .main-content::-webkit-scrollbar-thumb {
    background: var(--scrollbar-thumb-background);      /* the draggable handle */
    border-radius: var(--radius-2xl);
    /* Transparent border shrinks the visible thumb and pads it off the edge. */
    border: 2px solid transparent;
    background-clip: content-box;
  }

  .main-content::-webkit-scrollbar-thumb:hover {
    background: var(--scrollbar-thumb-background-hover);
    background-clip: content-box;
  }

  /* Touch screens scroll by swiping, so the bar only shows the position. */
  @media (pointer: coarse) {
    .main-content::-webkit-scrollbar {
      width: 4px;
      height: 4px;
    }

    .main-content::-webkit-scrollbar-thumb {
      border: 0;
    }
  }
</style>