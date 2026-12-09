import { ref, shallowRef } from 'vue'
import type { SpecialCharacter, SpecialCharacterGroup } from '../model/types'

// Loads the custom special-character set from data/characters.json and exposes
// it as browse-able groups plus a keyword search, the same interface the emoji
// picker's data composable exposes, so the two pickers are interchangeable.
//
// The JSON is dynamically imported so it is code-split into its own chunk and
// only fetched the first time a picker opens. Edit data/characters.json to
// change the available characters; nothing else needs to change.
//
// State is module-scoped: the file loads once and is shared by every picker
// instance in the app.

// Authoring shape in characters.json: only `char` is required. `label` (used for
// the tooltip and search) defaults to the glyph; `tags` default to none.
interface RawCharacter {
  char: string
  label?: string
  tags?: string[]
}

interface RawGroup {
  id: string
  name: string
  characters: RawCharacter[]
}

const loaded = ref(false)
const groups = shallowRef<SpecialCharacterGroup[]>([])

// Flat [char, haystack] pairs for search, the haystack (glyph + label + tags,
// lower-cased) is precomputed once so filtering is a cheap substring scan.
let searchIndex: { character: SpecialCharacter, haystack: string }[] = []

let loadPromise: Promise<void> | null = null

// Kick off (or reuse) the one-time load. Safe to call on every picker mount.
function ensureLoaded(): Promise<void> {
  if (loadPromise) return loadPromise

  loadPromise = (async () => {
    const mod = await import('../data/characters.json')
    const rawGroups = mod.default as RawGroup[]

    searchIndex = []
    groups.value = rawGroups.map((group) => {
      const characters = group.characters.map((raw) => {
        const character: SpecialCharacter = {
          char: raw.char,
          label: raw.label ?? raw.char,
          tags: raw.tags ?? [],
        }
        searchIndex.push({
          character,
          haystack: `${character.char} ${character.label} ${character.tags.join(' ')}`.toLowerCase(),
        })
        return character
      })
      return { id: group.id, name: group.name, characters }
    })

    loaded.value = true
  })()

  return loadPromise
}

// Case-insensitive substring match over glyph + label + tags. Empty query -> no
// results (callers show the grouped browse view instead).
function search(query: string): SpecialCharacter[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: SpecialCharacter[] = []
  for (const entry of searchIndex) {
    if (entry.haystack.includes(q)) out.push(entry.character)
  }
  return out
}

export function useSpecialCharacterData() {
  return { loaded, groups, ensureLoaded, search }
}
