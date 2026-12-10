import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorHtmlBlock from './EditorHtmlBlock.vue'
import { dragOverFramesPlugin } from './dragOverFrames'
import { HTML_BLOCK_DEFAULT_HEIGHT, htmlBlockHeight } from './height'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    htmlBlock: {
      /** Insert an empty HTML embed block, which then asks for its file. */
      insertHtmlBlock: () => ReturnType
    }
  }
}

/**
 * The `htmlBlock` node: a user's own HTML file, shown in a sandboxed iframe with its
 * scripts running, at a fixed height that can be changed by dragging.
 *
 * The file lives next to the owning page (notes/<pageUuid>/html/<uuid>.html, see the
 * media feature). The node stores that file name as `src`, the same way a PDF block
 * does; it's null until a file is picked in the block.
 *
 * Only the slash menu ("Embed HTML") creates one. Pasted or dropped HTML is not turned
 * into this block, and parseHTML only matches the block's own markup, so pasting HTML
 * from elsewhere still ends up as a code block. Copying a block within the app keeps it.
 *
 * An atom block. Not a drag source, so pressing in the iframe or the resize handle
 * doesn't move the node; the left-gutter drag handle still reorders it.
 */
export const HtmlBlock = Node.create({
  name: 'htmlBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-src') || null,
        renderHTML: (attributes) => (attributes.src ? { 'data-src': attributes.src } : {}),
      },
      height: {
        default: HTML_BLOCK_DEFAULT_HEIGHT,
        parseHTML: (element) => htmlBlockHeight(element.getAttribute('data-height')),
        renderHTML: (attributes) => ({ 'data-height': String(htmlBlockHeight(attributes.height)) }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="html-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'html-block' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorHtmlBlock)
  },

  // Keeps the iframes from swallowing drags (see dragOverFrames).
  addProseMirrorPlugins() {
    return [dragOverFramesPlugin()]
  },

  addCommands() {
    return {
      insertHtmlBlock:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    }
  },
})
