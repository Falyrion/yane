import { Extension } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface PlaceholderProps {
  /** The empty textblock the cursor is in (paragraph, heading, code block, etc.). */
  node: ProseMirrorNode
  /** Its immediate parent, used for context (listItem, blockquote, etc.), or null. */
  parent: ProseMirrorNode | null
}

export interface PlaceholderOptions {
  /** Returns the hint for the current empty block; empty string shows nothing. */
  placeholder: (props: PlaceholderProps) => string
  /** Class put on the decorated empty node (styled in the theme CSS). */
  emptyNodeClass: string
}

/**
 * Placeholder
 *
 * Shows a hint inside the empty block the cursor is currently in. This is a
 * deliberately small replacement for `@tiptap/extension-placeholder`: to reach
 * textblocks nested in lists/quotes that extension needs `includeChildren`,
 * which switches it to an incremental decoration cache that fails to clear the
 * hint off a line you navigate away from (stale decorations linger). We only
 * ever decorate ONE node (the block at the cursor) recomputed from scratch on
 * every render, so nothing is ever cached and nothing lingers. Resolving the
 * cursor's own parent (not the top-level block) is what lets it work inside
 * lists and quotes.
 */
export const Placeholder = Extension.create<PlaceholderOptions>({
  name: 'placeholder',

  addOptions() {
    return {
      emptyNodeClass: 'is-empty',
      placeholder: () => '',
    }
  },

  addProseMirrorPlugins() {
    const { editor } = this
    const options = this.options

    return [
      new Plugin({
        key: new PluginKey('placeholder'),
        props: {
          // Stateless: recomputed on every state change, so the hint always
          // reflects the current cursor and never leaves a stale copy behind.
          decorations: (state) => {
            if (!editor.isEditable) return null

            const { $anchor } = state.selection
            const node = $anchor.parent

            // Only an empty textblock gets a hint.
            if (!node.isTextblock || node.content.size > 0) return null

            const parent = $anchor.depth > 0 ? $anchor.node($anchor.depth - 1) : null
            const text = options.placeholder({ node, parent })
            if (!text) return null

            const from = $anchor.before($anchor.depth)
            const decoration = Decoration.node(from, from + node.nodeSize, {
              class: options.emptyNodeClass,
              'data-placeholder': text,
            })

            return DecorationSet.create(state.doc, [decoration])
          },
        },
      }),
    ]
  },
})
