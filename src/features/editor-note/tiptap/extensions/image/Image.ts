import BaseImage from '@tiptap/extension-image'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorImage from './EditorImage.vue'

/**
 * The editor's `image` node. It's the base @tiptap/extension-image (same node
 * name and schema) with a Vue NodeView bolted on so the stored file-name `src`
 * ref (`<imgUuid>.<ext>`) can be resolved (rebuilt into the owning page's path)
 * to a WebView-loadable asset URL at render time (see EditorImage.vue /
 * the media feature).
 *
 * Configured as a block image (`inline: false`) so it sits on its own line and
 * can be reordered by the left-gutter drag handle. `allowBase64` stays off: we
 * always persist a real file and reference it by ref, never inline base64.
 */
export const Image = BaseImage.extend({
  // Add `width` (px, for drag-to-resize) and `align` (block alignment) on top of
  // the base src/alt/title attributes. Both persist in the note JSON and round-
  // trip through HTML so a copied image keeps its size/alignment.
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('width') || element.style.width
          if (!raw) return null
          const value = parseInt(raw, 10)
          return Number.isFinite(value) ? value : null
        },
        renderHTML: (attributes) => (attributes.width ? { width: String(attributes.width) } : {}),
      },
      align: {
        default: 'left',
        parseHTML: (element) => element.getAttribute('data-align') || 'left',
        // 'left' is the default, so omit it to keep the serialized HTML clean.
        renderHTML: (attributes) =>
          attributes.align && attributes.align !== 'left' ? { 'data-align': attributes.align } : {},
      },
    }
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorImage)
  },
}).configure({ inline: false, allowBase64: false })
