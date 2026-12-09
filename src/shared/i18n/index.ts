import { createI18n } from 'vue-i18n'
import en from './locales/en.json'

// ---------------------------------------------------------------------------
// UI translations
// ---------------------------------------------------------------------------
// Every text the app shows comes from a language file in ./locales, one per
// language, with keys grouped by feature ("settings.language.title"). English is
// the reference: it's bundled with the app, it defines the keys (see
// vue-i18n.d.ts, which types `t()` from it), and it's what any key missing from
// another language falls back to. Other languages are separate chunks, loaded the
// first time they're picked.
//
// Components use `const { t } = useI18n()`. Code outside components (lists built
// at module level, dialogs) uses `i18n.global.t`, at the time the text is shown,
// so it follows a language switch.
//
// Which language is active is stored outside this module (see the settings
// feature's languageStore); this only knows the languages there are and how to
// switch between them.

// The languages the app ships, each with its name in its own language, which is
// how a language picker should show it.
export const SUPPORTED_LOCALES = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]['code']

export const DEFAULT_LOCALE: Locale = 'en'

export type MessageSchema = typeof en

export const i18n = createI18n({
  legacy: false,
  locale: DEFAULT_LOCALE as Locale,
  fallbackLocale: DEFAULT_LOCALE,
  // Only English is here at first; setLocale() adds the others as they're picked.
  // Typed with every locale so they can be switched to.
  messages: { en } as Record<Locale, MessageSchema>,
  // A language may translate only part of the keys while it's being worked on;
  // falling back to English for the rest is expected, so it isn't warned about. A
  // key missing from English too is still reported (in dev builds).
  fallbackWarn: false,
})

// The other languages, each its own chunk.
const loaders = import.meta.glob<{ default: Record<string, unknown> }>([
  './locales/*.json',
  '!./locales/en.json',
])

export function isLocale(value: unknown): value is Locale {
  return SUPPORTED_LOCALES.some((l) => l.code === value)
}

// The supported language closest to the system's (the WebView reports the OS
// display language), e.g. "de" for "de-AT". English when none matches.
export function systemLocale(): Locale {
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const tag of tags) {
    const base = tag?.toLowerCase().split('-')[0]
    if (isLocale(base)) return base
  }
  return DEFAULT_LOCALE
}

// Counts setLocale() calls, so a slow-loading language can't win over one picked
// after it.
let switchId = 0

// Show the app in `locale`, loading its language file first if needed. Also sets
// <html lang>, which screen readers, hyphenation and spellchecking go by.
export async function setLocale(locale: Locale): Promise<void> {
  const id = ++switchId
  if (!i18n.global.availableLocales.includes(locale)) {
    const load = loaders[`./locales/${locale}.json`]
    if (load) {
      const messages = (await load()).default
      // Partial on purpose (see fallbackWarn above), so not the full schema.
      i18n.global.setLocaleMessage(locale, messages as MessageSchema)
    }
  }
  if (id !== switchId) return
  i18n.global.locale.value = locale
  document.documentElement.lang = locale
}
