import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

// Line numbers for code blocks whose `lineNumbers` attribute is on.
//
// Each line start (the block's start and the position after every newline) gets
// a non-editable widget holding its number. The widget is absolutely positioned
// into the <pre>'s left padding, with no `top`, so it stays on the first visual
// row of its own line. That keeps numbers aligned even when a long line wraps,
// which a separate gutter column couldn't do. The styling lives with the node
// view (EditorCodeBlock.vue).
//
// Widgets are view-only: they never reach the document, the saved JSON, the
// clipboard or the Markdown export.

export const codeBlockLineNumbersKey = new PluginKey<DecorationSet>('codeBlockLineNumbers')

function lineNumberWidget(n: number): HTMLElement {
  const el = document.createElement('span')
  el.className = 'code-block__line-number'
  el.contentEditable = 'false'
  el.setAttribute('aria-hidden', 'true')
  el.textContent = String(n)
  return el
}

function buildDecorations(doc: ProseMirrorNode, typeName: string): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== typeName) return true
    if (node.attrs.lineNumbers) {
      // A code block holds plain text only, so text offsets map 1:1 onto
      // positions inside it (its content starts at pos + 1).
      const text = node.textContent
      const lineStarts = [0]
      for (let i = 0; i < text.length; i++) {
        if (text[i] === '\n') lineStarts.push(i + 1)
      }
      lineStarts.forEach((offset, index) => {
        const n = index + 1
        decorations.push(
          Decoration.widget(pos + 1 + offset, () => lineNumberWidget(n), {
            // Before the cursor at a line start, so typing there goes after it.
            side: -1,
            ignoreSelection: true,
            key: `code-line-${n}`,
          }),
        )
      })
    }
    // Code blocks have no block children to visit.
    return false
  })
  return DecorationSet.create(doc, decorations)
}

export function codeBlockLineNumbersPlugin(typeName: string): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: codeBlockLineNumbersKey,
    state: {
      init: (_, { doc }) => buildDecorations(doc, typeName),
      // Toggling the attribute and editing text both change the doc, so only a
      // doc change needs a rebuild.
      apply: (tr, old) => (tr.docChanged ? buildDecorations(tr.doc, typeName) : old),
    },
    props: {
      decorations(state) {
        return codeBlockLineNumbersKey.getState(state)
      },
    },
  })
}
