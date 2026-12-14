import '@/shared/randomUUID' // first: the modules below need it while they load

import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
// import '@fontsource/opendyslexic';

import '@/shared/styles/tokens.css'
// base.css holds every theme token (the Dark theme). The active theme is put into the page
// on top of it by the theme store (features/settings/themes/activeThemeSheet).
import '@/shared/styles/themes/base.css'
import '@/shared/styles/main.css'


import { createApp } from 'vue'
import { createPinia } from 'pinia'
import VueKonva from 'vue-konva'
import App from '@/app/App.vue'
import { router } from '@/app/router'
import { i18n } from '@/shared/i18n'
import { isTouchEvent } from '@/shared/screen'

// vue-konva registers the declarative canvas components (v-stage, v-layer,
// v-line, etc.) used by the whiteboard editor block
// (see features/editor-note/tiptap/extensions/whiteboard-block). It's the only consumer today;
// if startup cost ever matters it can be lazily registered from that feature
// instead, but the plugin API wants an app-level install.
createApp(App).use(createPinia()).use(router).use(i18n).use(VueKonva).mount('#app')

// No browser/WebView context menu anywhere in the app. Places that have their own
// menu (the file tree, the note editor) open it from their own `contextmenu`
// handler; everywhere else a right-click does nothing. In dev builds a
// Shift+right-click still shows the native menu, so "Inspect" stays reachable.
// A long press on text also sends this event, and blocking it there would block selecting
// the text.
document.addEventListener('contextmenu', (event) => {
  if (import.meta.env.DEV && event.shiftKey) return
  if (isTouchEvent(event) && event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return
  event.preventDefault()
})
