import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorPdfBlock from './EditorPdfBlock.vue'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pdfBlock: {
      /** Insert a PDF block for an already stored file. */
      insertPdfBlock: (attrs: { src: string; name: string }) => ReturnType
    }
  }
}

/**
 * The `pdfBlock` node: a PDF icon and a name that opens a PDF in the system's viewer.
 *
 * The PDF itself lives next to the owning page (notes/<pageUuid>/pdf/<uuid>.pdf, see
 * the media feature). The node stores that file name as `src`, the same way an image
 * does, plus a `name` to show. The name starts as the original file's name and can
 * be edited in the block without touching the file.
 *
 * An atom block. Not a drag source, so pressing in the name selects its text instead
 * of moving the node; the left-gutter drag handle still reorders it. Inserted via the
 * slash menu ("PDF"), by dropping or pasting a PDF, or with `insertPdfBlock`.
 */
export const PdfBlock = Node.create({
  name: 'pdfBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-src'),
        renderHTML: (attributes) => (attributes.src ? { 'data-src': attributes.src } : {}),
      },
      name: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-name') ?? '',
        renderHTML: (attributes) => (attributes.name ? { 'data-name': attributes.name } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="pdf-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'pdf-block' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorPdfBlock)
  },

  addCommands() {
    return {
      insertPdfBlock:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs }),
    }
  },
})
