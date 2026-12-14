<script setup>
  import { ref, watch } from 'vue';
  import { useRoute } from 'vue-router';
  import Sidebar from '@/app/layout/Sidebar.vue';
  import { UpdateToast } from '@/features/updates';

  // Every view scrolls in the same pane, so a different one starts at its top. Pages
  // share one view, and a note sets its own position (see EditFile).
  const route = useRoute()
  const pane = ref(null)
  watch(() => route.matched.at(-1), () => { if (pane.value) pane.value.scrollTop = 0 }, { flush: 'post' })
</script>

<template>
  <div class="layout">
    <Sidebar />

    <main ref="pane" class="main-content">
      <router-view />
      <UpdateToast />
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

    /* margin-top: 5px; */
    /* margin-bottom: 10px; */
    /* margin-right: 5px; */
    /* border-radius: 30px; */

    /* border-top-left-radius: 20px; */
    border-top-left-radius: 14px;
    /* border-top-left-radius: 0px; */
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
</style>