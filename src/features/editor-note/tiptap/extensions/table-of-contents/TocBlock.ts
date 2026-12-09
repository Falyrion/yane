import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorTocBlock from './EditorTocBlock.vue'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tocBlock: {
      /** Insert a table-of-contents block at the current selection. */
      insertTocBlock: () => ReturnType
    }
  }
}

/**
 * An in-document table-of-contents block, the Vue equivalent of Tiptap's React
 * "table of contents node" UI component (which is React-only source). It's an
 * atom block whose Vue node view renders the current heading list from the
 * `@tiptap/extension-table-of-contents` storage (already registered, see
 * TableOfContents.ts), so it needs no data of its own and stays in sync as
 * headings change. Clicking an entry scrolls that heading into view.
 *
 * Inserted via the slash menu (see extensions/slash-command/suggestion.ts) or the
 * `insertTocBlock` command.
 */
export const TocBlock = Node.create({
  name: 'tocBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  parseHTML() {
    return [{ tag: 'div[data-type="table-of-contents"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'table-of-contents' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorTocBlock)
  },

  addCommands() {
    return {
      insertTocBlock:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    }
  },
})
