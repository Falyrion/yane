// -----------------------------------------------------------------------
// DragSelection extension
//
// Tells whether the editor's latest transaction came from dragging a block.
// Dragging selects a block twice: the drag handle selects it as the drag starts
// (view.dragging is set by then), and the drop selects it where it lands (a
// transaction tagged uiEvent "drop").
//
// Blocks that open a source field when selected (the block equation, the diagram)
// read `editor.storage.dragSelection.selectedByDrag` to keep it closed for those.
// It's kept here rather than in their node views because a moved block gets a new
// node view, which would miss the drop transaction.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'

export interface DragSelectionStorage {
  selectedByDrag: boolean
}

declare module '@tiptap/core' {
  interface Storage {
    dragSelection: DragSelectionStorage
  }
}

export const DragSelection = Extension.create({
  name: 'dragSelection',

  addStorage(): DragSelectionStorage {
    return { selectedByDrag: false }
  },

  onTransaction({ transaction }) {
    this.storage.selectedByDrag = !!this.editor.view.dragging || transaction.getMeta('uiEvent') === 'drop'
  },
})
