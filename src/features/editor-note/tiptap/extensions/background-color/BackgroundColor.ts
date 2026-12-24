// -----------------------------------------------------------------------------
// BackgroundColor extension
//
// TipTap's text background color, drawn as the stroke of a text marker instead of
// a solid box. What a note stores is unchanged: a `backgroundColor` on the
// `textStyle` mark. Only the rendered span gets two additions, which the styles
// draw the stroke from (see .text-marker in style/main.css):
//   - the class `text-marker`
//   - the color as the custom property --_marker-color, since CSS can't read it
//     back from the inline `background-color`
//
// The `background-color` itself stays on the span, so text copied into another app
// keeps its color, and pasted text is read as before.
// -----------------------------------------------------------------------------

import { BackgroundColor as TiptapBackgroundColor } from '@tiptap/extension-text-style'

export const TEXT_MARKER_CLASS = 'text-marker'

export const BackgroundColor = TiptapBackgroundColor.extend({
  addGlobalAttributes() {
    return (this.parent?.() ?? []).map((group) => ({
      ...group,
      attributes: {
        ...group.attributes,
        backgroundColor: {
          ...group.attributes.backgroundColor,
          renderHTML: ({ backgroundColor }: Record<string, unknown>) => {
            if (typeof backgroundColor !== 'string' || !backgroundColor) return {}
            return {
              class: TEXT_MARKER_CLASS,
              style: `background-color: ${backgroundColor}; --_marker-color: ${backgroundColor}`,
            }
          },
        },
      },
    }))
  },
})
