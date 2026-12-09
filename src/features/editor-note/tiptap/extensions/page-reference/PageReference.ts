import { Node, mergeAttributes } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import { useFilesStore } from '@/features/pages'
import { i18n } from '@/shared/i18n'

import EditorPageReference from './EditorPageReference.vue'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageReference: {
      /** Insert a reference to the page with `pageId` at the caret, inside the text. */
      insertPageReference: (pageId: string) => ReturnType
    }
  }
}

// The text a reference stands for: the target's current title, or "Page deleted".
function referenceText(node: PMNode): string {
  const pageId = node.attrs.pageId as string | null
  const page = pageId ? useFilesStore().findPage(pageId) : null
  return page ? page.title : i18n.global.t('editorNote.pageDeleted')
}

/**
 * A page reference: A non-owning link to another page that sits inside the text,
 * like a weblink. It stores only the target's `pageId`; the display title/icon are
 * resolved live from the index at render time (see EditorPageReference.vue), so a
 * rename updates instantly and a deleted target degrades to a "Page deleted"
 * tombstone. Deleting it is a plain content edit with no effect on the referenced
 * page, and several references may point at the same page.
 *
 * An inline atom (no editable text of its own). Inserted via the slash menu's
 * "Page"/"Canvas" items (which create a child page), "Link to page", or the
 * `insertPageReference` command. Notes saved while this was a block keep it
 * directly in a block container; wrapBlockPageReferences moves those into a
 * paragraph of their own when the note loads.
 */
export const PageReference = Node.create({
  name: 'pageReference',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-page-id'),
        renderHTML: (attributes) =>
          attributes.pageId ? { 'data-page-id': attributes.pageId } : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-type="page-reference"]' }, { tag: 'div[data-type="page-reference"]' }]
  },

  renderHTML({ HTMLAttributes, node }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'page-reference' }), referenceText(node)]
  },

  // Plain-text copies get the page's title.
  renderText({ node }) {
    return referenceText(node)
  },

  // ProseMirror's `textContent` skips leaf nodes without leafText, so a heading
  // holding a reference would lose its title in the table of contents.
  // Tiptap calls this for EVERY node, with `this` being that node's context (so
  // `this.name` always equals `extension.name`); only the literal name tells
  // this node apart. Without it, emojis and other leaves read as "Page deleted".
  extendNodeSchema(extension) {
    if (extension.name !== 'pageReference') return {}
    return { leafText: referenceText }
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorPageReference)
  },

  addCommands() {
    return {
      // A space follows the reference, so typing goes on after it rather than
      // the caret sitting against the reference's edge.
      insertPageReference:
        (pageId: string) =>
        ({ commands }) =>
          commands.insertContent([
            { type: this.name, attrs: { pageId } },
            { type: 'text', text: ' ' },
          ]),
    }
  },
})
