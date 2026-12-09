import { defineStore } from 'pinia'
import { ref } from 'vue'

// Remembers the language last chosen in a code block's picker, so a newly created
// code block starts in that language instead of always defaulting to Plain text.
//
// In-memory only, on purpose: there's no persistence, so it resets on every app
// restart. It's a within-session convenience, not a saved preference. A fresh
// session starts back at Plain text. `null` means Plain text (no highlighting),
// matching the code block node's `language` attribute (see CodeBlock.ts).
export const useCodeBlockLanguageStore = defineStore('codeBlockLanguage', () => {
  const lastLanguage = ref<string | null>(null)

  // Record the language a user just picked (or cleared to Plain text). Called by
  // the picker (EditorCodeBlock.vue); read when a new block is created (the slash
  // command and the ``` / ~~~ input rules; see CodeBlock.ts / suggestion.ts).
  function setLastLanguage(language: string | null) {
    lastLanguage.value = language
  }

  return { lastLanguage, setLastLanguage }
})
