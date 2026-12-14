<script setup lang="ts">
  import { ref, onMounted, onBeforeUnmount } from 'vue'
  import { useRouter } from 'vue-router'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { DeletePageDialog, SearchPagesDialog, useFavouritesStore, useFilesStore, useLinksStore, useRecentsStore, useTabsStore } from '@/features/pages'
  import { useThemeStore, useImagePrefsStore, useGraphPrefsStore, useSidebarPrefsStore, useLanguageStore, DEFAULT_SETTINGS } from '@/features/settings'
  import { useRootPathStore } from '@/features/workspace'
  import { useUpdatesStore } from '@/features/updates'
  import { isTauri, isMacOS } from '@/shared/platform'
  import TitleBar from '@/app/layout/TitleBar.vue'
  import { addWelcomePage } from '@/features/templates'

  // macOS uses the native decorated window (rounded corners + shadow drawn by the
  // OS, see tauri.macos.conf.json), so the CSS rounding/transparency that shapes
  // the borderless Windows window must be turned off there.
  const mac = isMacOS()
  // The browser demo fills a browser tab, which has square corners.
  const browser = !isTauri()

  const filesStore = useFilesStore()
  // Instantiate in setup (not onMounted) so the store's immediate watcher applies
  // the default theme to <html> before the first render.
  const themeStore = useThemeStore()
  const imagePrefsStore = useImagePrefsStore()
  const graphPrefsStore = useGraphPrefsStore()
  const sidebarPrefsStore = useSidebarPrefsStore()
  const languageStore = useLanguageStore()
  const rootPathStore = useRootPathStore()
  const recentsStore = useRecentsStore()
  const favouritesStore = useFavouritesStore()
  const linksStore = useLinksStore()
  const tabsStore = useTabsStore()
  const updatesStore = useUpdatesStore()
  const router = useRouter()

  // Each workspace has its own settings.json. Every store reloads the shared settings
  // snapshot, so after a switch nothing of the previous workspace's settings is left
  // to be written into the new one's file.
  async function loadSettingsStores() {
    try {
      await themeStore.load()
      await imagePrefsStore.load()
      await graphPrefsStore.load()
      await sidebarPrefsStore.load()
    } catch (err) {
      console.error('[settings.json] failed to load:', err)
    }
  }

  rootPathStore.configure({
    seedFiles: { 'settings.json': JSON.stringify(DEFAULT_SETTINGS, null, 2) },
    // The in-memory tree, "Recents" and "Favourites" lists, page links and settings
    // came from the previous workspace; reload them from the new one. load() re-collapses every
    // folder, so the new workspace opens fully collapsed.
    onRootChanged: async () => {
      await Promise.all([filesStore.load(), recentsStore.load(), favouritesStore.load(), linksStore.load()])
      // After the tree, as tabs of pages that are gone are dropped.
      await tabsStore.load()
      await loadSettingsStores()
    },
    // A new workspace starts with the welcome note, opened.
    onCreated: async () => {
      const uuid = await addWelcomePage()
      return uuid ? `/edit-file/${uuid}` : null
    },
    startRoute: savedRoute,
  })

  // What a workspace opens with: the tab that was active in it, or its most recent page
  // when no tabs were saved. Null for the home page.
  function savedRoute(): string | null {
    return tabsStore.restored ? tabsStore.activeTab.path : recentPageRoute()
  }

  // The most recently opened page that still exists, or null when there is none.
  function recentPageRoute(): string | null {
    const recent = recentsStore.recents.find((uuid) => filesStore.findPage(uuid) !== null)
    return recent ? `/edit-file/${recent}` : null
  }

  // Where the app opens once the workspace is loaded. A URL that already names a
  // page or another view (a window reload keeps it) stays as it is.
  //  - The browser demo starts without pages every time, so it gets a fresh welcome
  //    note and opens it, as a new workspace does. A page from before a reload is
  //    gone, so its URL opens the welcome note too.
  //  - Otherwise the tab that was active, the most recently opened page that still
  //    exists, or the home page (see savedRoute).
  async function openStartPage() {
    await router.isReady()
    const at = router.currentRoute.value.path

    if (browser) {
      const uuid = await addWelcomePage()
      if (uuid && (at === '/' || at.startsWith('/edit-file/'))) await router.replace(`/edit-file/${uuid}`)
      return
    }

    if (at !== '/') {
      tabsStore.follow(router.currentRoute.value.fullPath)
      return
    }
    const route = savedRoute()
    if (route) await router.replace(route)
  }

  // Routes stay hidden until startup has loaded the workspace. The URL survives a
  // window reload, so a route can be the editor: opened before the notes root is
  // known, it would read the note as missing, show it blank, and save that blank
  // copy over the real file on the next edit.
  const workspaceReady = ref(false)

  // The window is transparent with a CSS-rounded shell (see .app-shell below). When
  // maximized the shell must go flush and square, otherwise the rounded corners
  // would clip transparent notches out of the screen corners. Track the state and
  // drive a class on the shell.
  const appWindow = isTauri() ? getCurrentWindow() : null
  const isMaximized = ref(false)
  let unlistenResized: (() => void) | undefined

  // Load persisted state once when the app starts.
  onMounted(async () => {
    // Resolve + activate the notes root FIRST. It widens the filesystem scope and
    // is the base every read/write below joins under, so it must finish before any
    // other IO. On failure the rest is skipped (loads would only throw too).
    // No active workspace (first start, or the saved one is gone): show the welcome
    // page, which loads the workspace through onRootChanged once one is created or
    // opened. replace() runs before the routes show, so a remembered editor URL
    // never opens without a workspace.
    // The language comes from config.json too (read by rootPathStore.load()) and is
    // applied before any route shows, the welcome page included, so no page first
    // renders in the wrong language.
    let ready = false
    
    try {
      ready = await rootPathStore.load()

      // Needs config.json, read by now. In the background, so a slow connection never
      // holds up the start.
      void updatesStore.checkOnStart()
    } catch (err) {
      console.error('[notes root] failed to initialise:', err)
    }

    try {
      await languageStore.load()
    } catch (err) {
      console.error('[i18n] failed to load the language:', err)
    }

    if (!ready) {
      await router.replace('/welcome')
      workspaceReady.value = true
      return
    }

    try {
      await filesStore.load()
    } catch (err) {
      console.error('[index.json] failed to load:', err)
    }

    await recentsStore.load()
    await favouritesStore.load()
    // Before any route opens, as opening a page updates its links.
    await linksStore.load()
    await tabsStore.load()
    // Before the routes show, so the home page doesn't flash first.
    try {
      await openStartPage()
    } catch (err) {
      console.error('[startup] failed to open the start page:', err)
    }
    workspaceReady.value = true

    await loadSettingsStores()
  })

  onMounted(async () => {
    if (!appWindow) return
    isMaximized.value = await appWindow.isMaximized()
    // Keep the square-corner state in sync however the window gets maximized or
    // restored (button, double-click, OS snap/shortcuts).
    unlistenResized = await appWindow.onResized(async () => {
      isMaximized.value = await appWindow.isMaximized()
    })
  })

  onBeforeUnmount(() => {
    unlistenResized?.()
  })
</script>

<template>
  <div class="app-shell" :class="{ 'app-shell--maximized': isMaximized, 'app-shell--macos': mac, 'app-shell--browser': browser }">
    <TitleBar :tabs="workspaceReady" />
    <div class="app-body">
      <RouterView v-if="workspaceReady" />
    </div>
    <DeletePageDialog />
    <!-- Also holds the Mod+K shortcut that opens it. -->
    <SearchPagesDialog />
  </div>
</template>

<style scoped>
  /* Column: fixed-height title bar on top, routed content fills the rest. Pinned
     to the viewport so only the inner columns scroll.

     The Tauri window is borderless AND transparent (decorations:false +
     transparent:true). Rounding the shell and clipping it here is what actually
     shapes the window: the corner triangles fall outside this radius, so they stay
     transparent and the desktop shows through (a true rounded window). (Previously
     the corners were Windows 11's own DWM rounding, which the opaque WebView2
     surface painted over on focus/hover, making the corners flicker to square.)
     The drop shadow is the OS window shadow (shadow:true in tauri.conf.json). */
  .app-shell {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100vh;
    height: 100dvh;  /* on phones, without the part behind the browser's address bar */
    /* Clear of a phone's notch and rounded corners (viewport-fit=cover in index.html).
       0 everywhere else. */
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    overflow: hidden;
    border-radius: var(--radius-lg);
    background: var(--app-background);
  }

  /* Maximized: fill the screen flush. Rounded corners here would clip transparent
     notches out of the display corners, so square it off. */
  .app-shell--maximized {
    border-radius: 0;
  }

  /* macOS: the window is natively decorated (real rounded corners + shadow from the
     OS), so drop the CSS rounding entirely, otherwise it would carve a smaller
     rounded rect inside the native one and reveal notches at the corners. */
  .app-shell--macos {
    border-radius: 0;
  }

  /* Browser demo: the app fills a browser tab, so there is no window to shape. */
  .app-shell--browser {
    border-radius: 0;
  }

  .app-body {
    flex: 1;
    min-height: 0;  /* let the content column own its scrolling */
  }
</style>
