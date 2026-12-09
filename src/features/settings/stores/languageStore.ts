import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { currentLanguage, saveLanguage } from '@/features/workspace'
import { isLocale, setLocale, systemLocale, type Locale } from '@/shared/i18n'

// The app's language. Unlike the other preferences it isn't in a workspace's
// settings.json but in $APPCONFIG/config.json: it applies to the whole app and is
// needed before any workspace is open (the welcome page). See saveLanguage in the
// workspace feature.
//
// Until the user picks a language (`choice` null), the system's is used; there's
// no separate "system language" option. load() once at startup, after config.json
// has been read; setLanguage() on a pick, which switches the UI and saves.
export const useLanguageStore = defineStore('language', () => {
  // The picked language, or null when none was picked yet.
  const choice = ref<Locale | null>(null)

  // The language the app is shown in.
  const active = computed<Locale>(() => choice.value ?? systemLocale())

  // Apply the saved language. Must run after the workspace store's load(), which
  // reads config.json. A code the app doesn't ship (anymore) counts as no pick.
  async function load() {
    const saved = currentLanguage()
    choice.value = isLocale(saved) ? saved : null
    await setLocale(active.value)
  }

  async function setLanguage(value: Locale) {
    choice.value = value
    await setLocale(value)
    try {
      await saveLanguage(value)
    } catch (err) {
      console.error('[config.json] failed to save the language:', err)
    }
  }

  return { active, load, setLanguage }
})
