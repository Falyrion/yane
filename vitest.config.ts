import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts: tests cover plain logic only, so they need the
// path alias but none of the app's Vue or devtools plugins.
export default defineConfig({
  // vue-i18n's build flags, as in vite.config.ts: some tested modules translate
  // texts (in English, the default language).
  define: {
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: false,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    // Vitest replaces CSS imports with an empty string. The built-in theme files and the
    // example theme in docs/themes/ are imported as text and tested, so they're kept.
    css: { include: [/(shared\/styles|docs)\/themes\/.*\.css/] },
  },
})
