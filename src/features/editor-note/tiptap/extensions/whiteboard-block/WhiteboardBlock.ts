import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorWhiteboardBlock from './EditorWhiteboardBlock.vue'
import { newBoardRef } from './whiteboardBlockStore'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    whiteboardBlock: {
      /** Insert an empty Konva whiteboard block at the current selection. */
      insertWhiteboardBlock: () => ReturnType
    }
  }
}

/**
 * The `whiteboardBlock` node, an in-document drawing block backed by Konva.
 *
 * It's an atom block (ProseMirror never looks inside it) whose Vue node view
 * hosts the editor-agnostic WhiteboardBlockCanvas (see canvas/) and persists the
 * drawing. The scene lives in its own file on disk next to the owning page
 * (notes/<pageUuid>/boards/<id>.json); the node stores only the board's uuid as
 * `src` and the path is rebuilt from the owning page at runtime, exactly as the
 * image node stores a ref to its bytes (see the media feature and
 * ./whiteboardBlockStore). The node view loads and saves that file, so drawing never
 * writes back into the note JSON.
 *
 * Inserted via the slash menu ("Whiteboard block") or the `insertWhiteboardBlock` command.
 */
export const WhiteboardBlock = Node.create({
  name: 'whiteboardBlock',
  group: 'block',
  atom: true,
  selectable: true,
  // Not a drag source: the block body is a drawing surface, so a press-drag must
  // paint, not start moving the node. Reordering is still available from the
  // left-gutter drag handle (see extensions/drag-blocks).
  draggable: false,

  addAttributes() {
    return {
      // This board's uuid. The scene file (notes/<pageUuid>/boards/<uuid>.json)
      // lives on disk and is loaded/saved by the node view, which rebuilds the
      // path from the owning page; only this uuid is persisted in the document,
      // serialized to `data-src` so it also survives HTML copy/paste. Mirrors the
      // image node's `src`.
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-src'),
        renderHTML: (attributes) => (attributes.src ? { 'data-src': attributes.src } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="whiteboard-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'whiteboard-block' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorWhiteboardBlock)
  },

  addCommands() {
    return {
      insertWhiteboardBlock:
        () =>
        ({ commands }) => {
          // The ref is just the board's uuid; its file is resolved into the open
          // page's boards/ dir by the node view at load/save time.
          return commands.insertContent({ type: this.name, attrs: { src: newBoardRef() } })
        },
    }
  },
})
