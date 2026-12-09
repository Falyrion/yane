import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorTimelineBlock from './EditorTimelineBlock.vue'
import { readItems, readItemsJson } from './timeline/items'
import { DEFAULT_SCALE, scaleById } from './timeline/scales'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    timelineBlock: {
      /** Insert an empty timeline block at the current selection. */
      insertTimelineBlock: () => ReturnType
    }
  }
}

/**
 * The `timelineBlock` node, a horizontal timeline of coloured bars, each spanning
 * a stretch of time, from days up to hundreds of millions of years.
 *
 * Unlike the whiteboard, everything lives in the node's own attributes (a title,
 * the time scale, and the items), so undo, copy/paste and moving the block between
 * pages work like any other block. The timeline itself (timeline/) knows nothing
 * of Tiptap; EditorTimelineBlock connects the two.
 *
 * Inserted via the slash menu ("Timeline") or the `insertTimelineBlock` command.
 */
export const TimelineBlock = Node.create({
  name: 'timelineBlock',
  group: 'block',
  atom: true,
  selectable: true,
  // Not a drag source: presses inside the block select and scroll the timeline.
  // Reordering is available from the left-gutter drag handle.
  draggable: false,

  addAttributes() {
    return {
      title: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-title') ?? '',
        renderHTML: (attributes) => (attributes.title ? { 'data-title': attributes.title } : {}),
      },
      scale: {
        default: DEFAULT_SCALE,
        parseHTML: (element) => scaleById(element.getAttribute('data-scale')).id,
        renderHTML: (attributes) => ({ 'data-scale': attributes.scale }),
      },
      // The bars (see timeline/items.ts). Read through readItems on every load, so
      // a damaged entry is dropped instead of breaking the block.
      items: {
        default: [],
        parseHTML: (element) => readItemsJson(element.getAttribute('data-items')),
        renderHTML: (attributes) =>
          Array.isArray(attributes.items) && attributes.items.length > 0
            ? { 'data-items': JSON.stringify(readItems(attributes.items)) }
            : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="timeline-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'timeline-block' })]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorTimelineBlock)
  },

  addCommands() {
    return {
      insertTimelineBlock:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { title: '', scale: DEFAULT_SCALE, items: [] } }),
    }
  },
})
