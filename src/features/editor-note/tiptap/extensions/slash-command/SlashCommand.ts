// -----------------------------------------------------------------------
// SlashCommand extension
//
// A thin TipTap extension that plugs the @tiptap/suggestion utility into the
// editor with a '/' trigger. All the interesting behaviour (items, filtering,
// rendering) lives in ./suggestion.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'

import { suggestion } from './suggestion'

export const SlashCommand = Extension.create({
  name: 'slashCommand',

  addOptions() {
    return {
      suggestion,
    }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
      }),
    ]
  },
})

export default SlashCommand
