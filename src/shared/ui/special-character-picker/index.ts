// Public API (barrel) for the special-character-picker plugin.
//
// A standalone, reusable picker mirroring the emoji picker: consumers import the
// component and drop it in, wiring its `select` event to whatever inserts/stores
// the glyph. The available characters live in data/characters.json. Edit that
// file to change them; no code changes needed.
//
//   import { SpecialCharacterPicker } from '@/shared/ui/special-character-picker'

export { default as SpecialCharacterPicker } from './components/SpecialCharacterPicker.vue'

export type { SpecialCharacter, SpecialCharacterGroup } from './model/types.js'
