<script setup>
  import { onBeforeUnmount, ref, watch } from 'vue';
  import { useRoute, useRouter } from 'vue-router';
  import Sidebar from '@/app/layout/Sidebar.vue';
  import { useSidebarDrawer } from '@/app/layout/useSidebarDrawer';
  import { UpdateToast } from '@/features/updates';

  // Every view scrolls in the same pane, so a different one starts at its top. Pages
  // share one view, and a note sets its own position (see EditFile).
  const route = useRoute()
  const pane = ref(null)
  watch(() => route.matched.at(-1), () => { if (pane.value) pane.value.scrollTop = 0 }, { flush: 'post' })

  // On a narrow screen the sidebar covers the page, so it closes once something was picked
  // in it. A guard rather than a watcher, as it also runs for the page that is already open.
  const { isOpen: drawerOpen, close: closeDrawer } = useSidebarDrawer()
  onBeforeUnmount(useRouter().afterEach(closeDrawer))
</script>

<template>
  <div class="layout">
    <Sidebar />

    <!-- Dims the page behind the open drawer; a tap on it closes the drawer. -->
    <Transition name="drawer-backdrop">
      <div v-if="drawerOpen" class="drawer-backdrop" @click="closeDrawer" />
    </Transition>

    <main ref="pane" class="main-content" :inert="drawerOpen">
      <router-view />
      <UpdateToast />
    </main>
    
  </div>
</template>

<style scoped>
  .layout {
    position: relative; /* Containing block for the drawer and its backdrop */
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

    /* margin-top: 5px; */
    /* margin-bottom: 10px; */
    /* margin-right: 5px; */
    /* border-radius: 30px; */

    /* border-top-left-radius: 20px; */
    border-top-left-radius: 14px;
    /* border-top-left-radius: 0px; */
  }

  /* ------------------------------------------------------------------------------------
  Narrow screens: the sidebar is a drawer over the page (see Sidebar.vue)
  ------------------------------------------------------------------------------------ */

  /* Above everything in the page (its loading overlay is at 50), below the drawer. */
  .drawer-backdrop {
    position: absolute;
    inset: 0;
    z-index: 59;
    background: var(--dialog-backdrop-background);
  }

  .drawer-backdrop-enter-active,
  .drawer-backdrop-leave-active {
    transition: opacity var(--transition-duration) var(--transition-timing-function);
  }

  .drawer-backdrop-enter-from,
  .drawer-backdrop-leave-to {
    opacity: 0;
  }

  /* No sidebar beside the page for its corner to curve away from. */
  @media (max-width: 719.98px) {
    .main-content {
      border-top-left-radius: 0;
    }
  }

  /* ------------------------------------------------------------------------------------
  Scrollbar (WebKit / Chromium / Tauri WebView)
  ------------------------------------------------------------------------------------ */

  .main-content::-webkit-scrollbar {
    width: 15px;              /* thickness of the vertical bar */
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