// -----------------------------------------------------------------------
// Emoji extension
//
// Wraps @tiptap/extension-emoji. The base extension already provides the ":"
// trigger, the inline `emoji` node, its input/paste rules, and a default
// suggestion (char, insert command, allow, plugin key). We only merge in our
// `items` filter and Vue `render` so a menu pops up on ":" (see ./suggestion).
//
// The emoji node is a leaf with no text of its own, so ProseMirror's
// `textContent` skipped it: a heading "🚀 Launch" read as " Launch", and a
// heading of only an emoji read as empty. The table of contents (block and side
// mini-map) lists headings by `textContent` and drops empty ones, so those
// emojis went missing there. `leafText` gives the node its character (the same
// text as the extension's renderText: the emoji, or ":name:" when unknown), so
// `textContent` includes it.
// -----------------------------------------------------------------------

import BaseEmoji, { shortcodeToEmoji } from '@tiptap/extension-emoji'
import type { Node as PMNode } from '@tiptap/pm/model'

import { suggestion } from './suggestion'

// configure() deep-merges: the default suggestion's char/command/allow/pluginKey
// are kept, and our items + render are added on top.
export const Emoji = BaseEmoji.extend({
  // Tiptap calls this for EVERY node, with `this` being that node's context (so
  // `this.name` always equals `extension.name`); only the literal name tells the
  // emoji node apart from other leaves (page references, math, images).
  extendNodeSchema(extension) {
    if (extension.name !== 'emoji') return {}
    const emojis = this.options.emojis
    return {
      leafText: (node: PMNode) => {
        const name = node.attrs.name as string
        return shortcodeToEmoji(name, emojis)?.emoji || `:${name}:`
      },
    }
  },
}).configure({
  suggestion,
})

export default Emoji
