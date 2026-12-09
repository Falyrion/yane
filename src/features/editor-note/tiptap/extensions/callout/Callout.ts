import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorCallout from './EditorCallout.vue'

// The emoji a new callout starts with.
export const DEFAULT_CALLOUT_EMOJI = '💡'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      /** Wrap the selected blocks in a callout. */
      setCallout: (attributes?: { emoji?: string }) => ReturnType
      /** Wrap the selected blocks in a callout, or unwrap them if they're in one. */
      toggleCallout: (attributes?: { emoji?: string }) => ReturnType
      /** Lift the selected blocks out of their callout. */
      unsetCallout: () => ReturnType
    }
  }
}

/**
 * A callout: a box that wraps blocks like a quote does, with an emoji in a column
 * of its own on the left. The emoji is the node's only attribute, so changing it
 * is an ordinary editor step (undo works).
 *
 * The Vue node view (EditorCallout) draws the two columns and the emoji picker.
 * renderHTML gives the same structure as plain HTML, which is what copy and paste
 * carries, so a pasted callout keeps its emoji.
 */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  // Holds any block a quote can, including lists, headings and other callouts.
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      emoji: {
        default: DEFAULT_CALLOUT_EMOJI,
        parseHTML: (element) => element.getAttribute('data-emoji') || DEFAULT_CALLOUT_EMOJI,
        renderHTML: (attributes) => ({ 'data-emoji': attributes.emoji }),
      },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="callout"]',
        // The blocks sit in the content column; the emoji beside it isn't content.
        // Falls back to the whole element for HTML that only has the outer div.
        contentElement: (element: HTMLElement) =>
          element.querySelector<HTMLElement>(':scope > .callout__content') ?? element,
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'callout', class: 'callout' }),
      ['div', { class: 'callout__icon', contenteditable: 'false' }, ['span', { class: 'callout__emoji' }, node.attrs.emoji]],
      ['div', { class: 'callout__content' }, 0],
    ]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorCallout)
  },

  addCommands() {
    return {
      setCallout: (attributes) => ({ commands }) => commands.wrapIn(this.name, attributes),
      toggleCallout: (attributes) => ({ commands }) => commands.toggleWrap(this.name, attributes),
      unsetCallout: () => ({ commands }) => commands.lift(this.name),
    }
  },
})
