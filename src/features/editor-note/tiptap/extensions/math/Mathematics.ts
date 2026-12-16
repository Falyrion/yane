import {
  InlineMath as BaseInlineMath,
  BlockMath as BaseBlockMath,
} from '@tiptap/extension-mathematics'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'

import EditorBlockMath from './EditorBlockMath.vue'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    toggleInlineMath: {
      /**
       * Turns the selected text into an inline equation, or a selected inline equation
       * back into its LaTeX source as text.
       */
      toggleInlineMath: () => ReturnType
    }
  }
}

/**
 * Math support: inline and block equations rendered with KaTeX
 * (@tiptap/extension-mathematics). Both are atom nodes holding their LaTeX
 * source in `attrs.latex`, serialized in the note JSON like any other node.
 *
 * Creation is via the extension's built-in input rules (`$$…$$` for inline and
 * `$$$…$$$` for a block (kept as defaults)) plus a slash-menu entry. Inline math can
 * also be made from selected text, and turned back into text, with `toggleInlineMath`
 * (the bubble menu's Math row).
 *
 * `throwOnError: false` makes KaTeX render invalid LaTeX as a red error string
 * in place instead of throwing.
 *
 * Registered as the two nodes (not the bundle) so we can give `blockMath` a Vue
 * node view: a click-to-edit LaTeX source field below the rendered equation.
 * Inline math keeps the extension's built-in rendering (read-only; edit 
 * by deleting + retyping).
 *
 * Requires KaTeX's stylesheet, imported once where the editor mounts
 * (see TipTapEditor.vue).
 */
const katexOptions = { throwOnError: false }

export const InlineMath = BaseInlineMath.extend({
  addCommands() {
    return {
      ...this.parent?.(),

      toggleInlineMath: () => ({ state, tr, dispatch }) => {
        const { selection, schema } = state
        const { from, to, $from, $to } = selection

        // A selected equation goes back to its source, which stays selected, so
        // the same row turns it into an equation again.
        if (selection instanceof NodeSelection && selection.node.type === this.type) {
          const latex: string = selection.node.attrs.latex
          if (!latex) return false
          if (dispatch) {
            tr.replaceWith(from, to, schema.text(latex, selection.node.marks))
            tr.setSelection(TextSelection.create(tr.doc, from, from + latex.length))
          }
          return true
        }

        // Text within one paragraph or heading. Equations already in it bring their
        // source along, so nothing selected is lost.
        if (selection.empty || !$from.sameParent($to) || !$from.parent.inlineContent) return false
        const source = state.doc.textBetween(from, to, ' ', (node: PMNode) =>
          node.type === this.type ? node.attrs.latex : '',
        )
        const latex = source.trim()
        if (!latex) return false

        if (dispatch) {
          // A double-click often takes the space after a word too: that stays text,
          // outside the equation.
          const marks = $from.marks()
          const before = source.slice(0, source.length - source.trimStart().length)
          const after = source.slice(source.trimEnd().length)
          const nodes = [
            before && schema.text(before, marks),
            this.type.create({ latex }),
            after && schema.text(after, marks),
          ].filter((node): node is PMNode => !!node)

          tr.replaceWith(from, to, Fragment.fromArray(nodes))
          // The new equation stays selected, so the menu stays and shows it as chosen.
          tr.setSelection(NodeSelection.create(tr.doc, from + before.length))
        }
        return true
      },
    }
  },
}).configure({ katexOptions })

export const BlockMath = BaseBlockMath.extend({
  addNodeView() {
    return VueNodeViewRenderer(EditorBlockMath)
  },
}).configure({ katexOptions })

// Spread into the editor's extensions array (see TipTapEditor.vue).
export const Mathematics = [InlineMath, BlockMath]
