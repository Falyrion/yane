// Public API (barrel) for the emoji-picker feature.
//
// A standalone, reusable picker: consumers import the component and drop it in,
// wiring its `select` / `clear` events to whatever they store the glyph in.
// Nothing about the file tree (or any other feature) leaks in here.
//
//   import { EmojiPicker } from '@/shared/ui/emoji-picker'

export { default as EmojiPicker } from './components/EmojiPicker.vue'

export type { Emoji, EmojiGroup } from './model/types.js'
