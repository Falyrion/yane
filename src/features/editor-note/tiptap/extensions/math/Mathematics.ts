import {
  InlineMath as BaseInlineMath,
  BlockMath as BaseBlockMath,
} from '@tiptap/extension-mathematics'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorBlockMath from './EditorBlockMath.vue'

/**
 * Math support: inline and block equations rendered with KaTeX
 * (@tiptap/extension-mathematics). Both are atom nodes holding their LaTeX
 * source in `attrs.latex`, serialized in the note JSON like any other node.
 *
 * Creation is via the extension's built-in input rules (`$$…$$` for inline and
 * `$$$…$$$` for a block (kept as defaults)) plus a slash-menu entry.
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

export const InlineMath = BaseInlineMath.configure({ katexOptions })

export const BlockMath = BaseBlockMath.extend({
  addNodeView() {
    return VueNodeViewRenderer(EditorBlockMath)
  },
}).configure({ katexOptions })

// Spread into the editor's extensions array (see TipTapEditor.vue).
export const Mathematics = [InlineMath, BlockMath]
