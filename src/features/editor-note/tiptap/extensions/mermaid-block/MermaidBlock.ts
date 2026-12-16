import { Node, mergeAttributes } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorMermaidBlock from './EditorMermaidBlock.vue'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mermaidBlock: {
      /**
       * Insert a diagram block with the given Mermaid source, at `pos` or the caret.
       * The caret ends up just after the block, so its source field stays closed.
       */
      insertMermaidBlock: (options: { code: string; pos?: number }) => ReturnType
    }
  }
}

/**
 * The `mermaidBlock` node: a diagram drawn by Mermaid from its text source.
 *
 * Works like the block equation (extensions/math): an atom node holding its source
 * in `attrs.code`, shown as the drawn diagram. Clicking it (or arrowing onto it)
 * selects it, which opens a source field under the diagram; the diagram follows
 * the source as it's typed (see EditorMermaidBlock.vue).
 *
 * The slash menu ("Diagram") inserts one with a small example diagram. Markdown
 * export writes it as a ```mermaid fence (see markdownExport.ts), which GitHub,
 * Obsidian and others draw too.
 */
export const MermaidBlock = Node.create({
  name: 'mermaidBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      code: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-code') ?? '',
        renderHTML: (attributes) => ({ 'data-code': attributes.code }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="mermaid-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'mermaid-block' })]
  },

  // Copied as plain text, the block is its source.
  renderText({ node }) {
    return node.attrs.code
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorMermaidBlock)
  },

  addCommands() {
    return {
      insertMermaidBlock:
        ({ code, pos }) =>
        ({ commands, tr }) => {
          if (!commands.insertContentAt(pos ?? tr.selection.from, { type: this.name, attrs: { code } })) {
            return false
          }

          // A block inserted on its own is left selected, which would open its
          // source field right away. Move the caret into the line after it instead,
          // adding an empty one if a text line doesn't follow.
          const { selection } = tr
          if (!(selection instanceof NodeSelection) || selection.node.type.name !== this.name) return true
          const after = selection.to
          if (!tr.doc.nodeAt(after)?.isTextblock) {
            tr.insert(after, tr.doc.type.schema.nodes.paragraph.create())
          }
          tr.setSelection(TextSelection.create(tr.doc, after + 1))
          return true
        },
    }
  },
})
