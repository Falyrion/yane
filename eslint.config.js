import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tsParser from '@typescript-eslint/parser'
import vueParser from 'vue-eslint-parser'
import * as jsoncParser from 'jsonc-eslint-parser'
import vueI18n from '@intlify/eslint-plugin-vue-i18n'

// Import boundaries of the feature-first structure (see README). Each feature lists
// the features it may depend on; anything else, or a cycle back, is an error. Other
// features are reached only through their index.ts, so their internals can change
// freely.
const FEATURE_DEPENDENCIES = {
  storage: [],
  workspace: ['storage'],
  updates: ['workspace'],
  settings: ['workspace', 'updates', 'storage'],
  pages: ['workspace', 'storage', 'media'],
  media: ['workspace', 'settings', 'storage'],
  'editor-note': ['workspace', 'storage', 'settings', 'pages', 'media', 'templates'],
  'editor-whiteboard': ['pages', 'media'],
  graph: ['workspace', 'settings', 'pages'],
  home: ['pages', 'media'],
  templates: ['workspace', 'pages'],
}

const FEATURES = Object.keys(FEATURE_DEPENDENCIES)

const NO_APP = {
  group: ['@/app', '@/app/**'],
  message: 'Only src/app may import from the app layer. Pass what the feature needs in from the app instead.',
}

const NO_DEEP_IMPORTS = {
  group: ['@/features/*/**'],
  message: "Import another feature through its index.ts, e.g. '@/features/pages'.",
}

// Translations (see src/shared/i18n and the README's "Translations"). The rules read
// the language files from here. They're listed as exact paths, because the plugin's
// own pattern matching (glob 10) finds no files on Windows with current Node versions.
const LOCALE_DIR = 'src/shared/i18n/locales'
const LOCALE_FILES = readdirSync(new URL(`./${LOCALE_DIR}`, import.meta.url))
  .filter((name) => name.endsWith('.json'))
  .map((name) => `${LOCALE_DIR}/${name}`)

const I18N_SETTINGS = {
  'vue-i18n': {
    localeDir: LOCALE_FILES,
    messageSyntaxVersion: '^11.0.0',
    cwd: fileURLToPath(new URL('.', import.meta.url)),
  },
}

// Text that may stay as it is in a template: units and type samples (the "Aa" on
// each theme card in Settings), which aren't translated, and anything without
// letters (symbols, numbers, punctuation).
const NOT_TRANSLATED = {
  ignorePattern: '^[^\\p{L}]*$',
  ignoreText: ['Aa', 'px'],
  // Text in these attributes is shown too (as a tooltip, a placeholder, or read out).
  attributes: { '/.+/': ['title', 'aria-label', 'placeholder', 'alt', 'label'] },
}

function restrictImports(patterns, paths = []) {
  return { 'no-restricted-imports': ['error', { patterns, paths }] }
}

function featureRules(name) {
  const forbidden = FEATURES.filter((f) => f !== name && !FEATURE_DEPENDENCIES[name].includes(f))
  const patterns = [
    NO_APP,
    { ...NO_DEEP_IMPORTS, group: [...NO_DEEP_IMPORTS.group, `!@/features/${name}/**`] },
  ]
  if (forbidden.length > 0) {
    patterns.push({
      group: forbidden.map((f) => `@/features/${f}`),
      message: `The ${name} feature may only depend on: ${FEATURE_DEPENDENCIES[name].join(', ') || 'shared'}. See FEATURE_DEPENDENCIES in eslint.config.js.`,
    })
  }
  const ownIndex = {
    name: `@/features/${name}`,
    message: "Inside a feature, import the file directly rather than the feature's own index.ts, which would create a cycle.",
  }
  return restrictImports(patterns, [ownIndex])
}

export default [
  {
    files: ['src/**/*.ts'],
    languageOptions: { parser: tsParser },
  },
  {
    files: ['src/**/*.vue'],
    languageOptions: {
      parser: vueParser,
      parserOptions: { parser: tsParser },
    },
  },
  {
    files: ['src/main.ts', 'src/app/**'],
    rules: restrictImports([NO_DEEP_IMPORTS]),
  },
  {
    files: ['src/shared/**'],
    rules: restrictImports([
      NO_APP,
      {
        group: ['@/features', '@/features/**'],
        message: 'Shared code must not know about features. Move it into the feature, or pass the value in.',
      },
    ]),
  },
  ...FEATURES.map((name) => ({
    files: [`src/features/${name}/**`],
    rules: featureRules(name),
  })),
  // Every text a template shows comes from the language files, and every key used
  // exists there. The dev-only board panel isn't translated.
  {
    files: ['src/**/*.vue', 'src/**/*.ts'],
    ignores: ['src/features/editor-whiteboard/dev/**'],
    plugins: { '@intlify/vue-i18n': vueI18n },
    settings: I18N_SETTINGS,
    rules: {
      '@intlify/vue-i18n/no-raw-text': ['error', NOT_TRANSLATED],
      '@intlify/vue-i18n/no-missing-keys': 'error',
    },
  },
  // The language files: the same keys in each, no key twice, and messages vue-i18n
  // can read (a stray "|" or "{" would break one).
  {
    files: ['src/shared/i18n/locales/*.json'],
    languageOptions: { parser: jsoncParser },
    plugins: { '@intlify/vue-i18n': vueI18n },
    settings: I18N_SETTINGS,
    rules: {
      '@intlify/vue-i18n/no-missing-keys-in-other-locales': 'error',
      '@intlify/vue-i18n/no-duplicate-keys-in-locale': 'error',
      '@intlify/vue-i18n/valid-message-syntax': 'error',
    },
  },
]
