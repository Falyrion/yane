import { ref, shallowRef, watch } from 'vue'
import { i18n, type Locale } from '@/shared/i18n'
import type { Emoji, EmojiGroup } from '../model/types'

// Loads the emojibase dataset on demand and exposes it as browse-able groups
// plus a keyword search. The dataset (~1 MB JSON) is dynamically imported so it
// is code-split into its own chunk and only fetched the first time a picker
// opens, never part of app startup.
//
// The names, search words and group names are in the app's language: emojibase
// ships a dataset per language, and the one for the current language is loaded.
// After a language switch the next load (or an open picker) fetches the new one.
//
// State is module-scoped: the dataset loads once per language and is shared by
// every picker instance in the app.

// emojibase group index for skin-tone / hair "component" emoji, not standalone
// icons, so we drop them from the picker.
const COMPONENT_GROUP = 2

// Raw shape of the fields we read from emojibase-data/<language>/data.json.
interface RawEmoji {
  emoji: string
  label: string
  tags?: string[]
  group?: number
  order?: number
}

interface RawGroupMessage {
  message: string
  order: number
}

// Each language's dataset and group names. Written out per language, as the bundler
// can only split imports it can see.
const DATASETS: Record<Locale, () => Promise<[{ default: unknown }, { default: unknown }]>> = {
  en: () => Promise.all([import('emojibase-data/en/data.json'), import('emojibase-data/en/messages.json')]),
  de: () => Promise.all([import('emojibase-data/de/data.json'), import('emojibase-data/de/messages.json')]),
}

const loaded = ref(false)
const groups = shallowRef<EmojiGroup[]>([])

// Flat [emoji, haystack] pairs for search. The haystack (label + tags, lower-
// cased) is precomputed once so filtering is a cheap substring scan.
let searchIndex: { emoji: Emoji, haystack: string }[] = []

// The language the current (or running) load is for, and that load.
let loadedLocale: Locale | null = null
let loadPromise: Promise<void> | null = null
// Counts loads, so one that finishes after a newer one started is dropped.
let loadId = 0

// Group names start lowercase in English ("smileys & emotion" -> "Smileys & Emotion");
// other languages write them as they should read, apart from maybe the first letter.
function groupName(text: string, locale: Locale): string {
  if (locale === 'en') return text.replace(/\b\w/g, (c) => c.toUpperCase())
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// Kick off (or reuse) the load for the app's language. Safe to call on every picker
// mount.
function ensureLoaded(): Promise<void> {
  const locale = i18n.global.locale.value as Locale
  if (loadPromise && loadedLocale === locale) return loadPromise

  loadedLocale = locale
  const id = ++loadId
  loadPromise = (async () => {
    const [dataMod, messagesMod] = await DATASETS[locale]()
    // A later load, for another language, takes over.
    if (id !== loadId) return

    const rawEmojis = dataMod.default as RawEmoji[]
    const rawGroups = (messagesMod.default as { groups: RawGroupMessage[] }).groups

    // group order -> display name
    const groupNames = new Map(rawGroups.map((g) => [g.order, groupName(g.message, locale)]))

    // Bucket emoji by group, keeping only real, standalone glyphs (has a group,
    // isn't a skin-tone/hair component).
    const index: typeof searchIndex = []
    const byGroup = new Map<number, Emoji[]>()
    for (const raw of rawEmojis) {
      if (raw.group === undefined || raw.group === COMPONENT_GROUP) continue

      const emoji: Emoji = { emoji: raw.emoji, label: raw.label, tags: raw.tags ?? [] }
      ;(byGroup.get(raw.group) ?? byGroup.set(raw.group, []).get(raw.group)!).push(emoji)

      index.push({ emoji, haystack: `${raw.label} ${emoji.tags.join(' ')}`.toLowerCase() })
    }
    searchIndex = index

    // Materialise groups in emojibase order.
    groups.value = [...byGroup.keys()]
      .sort((a, b) => a - b)
      .map((key) => ({ key, name: groupNames.get(key) ?? `Group ${key}`, emojis: byGroup.get(key)! }))

    loaded.value = true
  })()
  return loadPromise
}

// A language switch while the data is in use loads it in the new language. Until
// then the old names stay, so an open picker never goes blank.
watch(() => i18n.global.locale.value, () => {
  if (loadPromise) void ensureLoaded()
})

// Case-insensitive substring match over label + tags. Empty query -> no results
// (callers show the grouped browse view instead).
function search(query: string): Emoji[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: Emoji[] = []
  for (const entry of searchIndex) {
    if (entry.haystack.includes(q)) out.push(entry.emoji)
  }
  return out
}

export function useEmojiData() {
  return { loaded, groups, ensureLoaded, search }
}
