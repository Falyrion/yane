// -----------------------------------------------------------------------
// SelectionRing extension
//
// Blocks like the table of contents, sketch or PDF get a ring while they're
// selected (see "Selected block" in main.css). That ring is meant for a selection
// over several blocks only. A block alone is selected as a whole (ProseMirror's
// NodeSelection) right after it's inserted from the slash menu, when it's clicked
// and while it's dragged, and the ring isn't wanted there.
//
// So while the selection is a single selected block, the editor element gets the
// class `has-node-selection`, and main.css draws no ring under it. A selection
// across several blocks (dragging over them, Shift+click, Ctrl+A) keeps the ring
// on every block it covers. Only the ring changes: what a block does when selected
// (the image toolbar, the formula source, etc.) stays as it is.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'

export const NODE_SELECTION_CLASS = 'has-node-selection'

export const SelectionRing = Extension.create({
  name: 'selectionRing',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('selectionRing'),
        props: {
          attributes: (state): Record<string, string> =>
            state.selection instanceof NodeSelection ? { class: NODE_SELECTION_CLASS } : {},
        },
      }),
    ]
  },
})
