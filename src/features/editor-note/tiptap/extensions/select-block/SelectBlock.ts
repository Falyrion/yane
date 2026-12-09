// -----------------------------------------------------------------------
// SelectBlock extension
//
// Makes "select all" work on one block only: Mod-A (and the right-click menu's
// "Select all") selects the text of the block the caret is in, like a paragraph,
// heading, list item's line, table cell's line, the whole code of a code block,
// etc. It never selects the whole note.
//
// When the selection spans several blocks, the block holding its moving end
// (the head) is used. With no text block there (a selected image, whiteboard,
// etc.) or an empty one, nothing changes.
//
// Runs before TipTap's own Mod-A (core keymap, which selects the whole document)
// thanks to its higher priority, and always claims the key so that never runs.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    selectBlock: {
      // Select the text of the block the caret (selection head) is in.
      selectBlockContent: () => ReturnType
    }
  }
}

export const SelectBlock = Extension.create({
  name: 'selectBlock',

  // Above the core keymap (100), so our Mod-A wins.
  priority: 1000,

  addCommands() {
    return {
      selectBlockContent: () => ({ state, tr, dispatch }) => {
        const { $head } = state.selection
        if (!$head.parent.isTextblock) return false

        const start = $head.start()
        const end = $head.end()
        if (end === start) return false

        if (dispatch) tr.setSelection(TextSelection.create(tr.doc, start, end))
        return true
      },
    }
  },

  addKeyboardShortcuts() {
    return {
      // `|| true`: claim Mod-A even when there's nothing to select, so the core
      // keymap's whole-document select-all never runs.
      'Mod-a': () => this.editor.commands.selectBlockContent() || true,
    }
  },
})

export default SelectBlock
