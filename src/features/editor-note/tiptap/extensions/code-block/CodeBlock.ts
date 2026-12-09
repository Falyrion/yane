import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { textblockTypeInputRule, type Editor } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'

import EditorCodeBlock from './EditorCodeBlock.vue'
import { lowlight } from './lowlight'
import { useCodeBlockLanguageStore } from './codeBlockLanguageStore'
import { codeBlockLineNumbersPlugin } from './lineNumbers'

// Fence input-rule patterns (``` and ~~~), matching the base extension's own.
// An optional language may follow the fence (e.g. ```ts); the capture group is
// undefined when none is typed.
const backtickInputRegex = /^```([a-z]+)?[\s\n]$/
const tildeInputRegex = /^~~~([a-z]+)?[\s\n]$/

// One indentation step in a code block: four spaces.
const INDENT = '    '

// Tab / Shift+Tab inside a code block, like in a code editor:
//   - Tab with just a caret inserts one indentation step at the caret.
//   - Tab with a selection indents every line the selection touches, from the
//     start of the line, and keeps the same text selected.
//   - Shift+Tab takes one step (up to four spaces, or one tab character) off the
//     start of every touched line, or of the caret's line.
// A selection ending right at the start of a line doesn't count that line.
// Returns false outside a code block (or for a selection that leaves it), so Tab
// keeps its usual meaning everywhere else, e.g. indenting list items.
function indentCodeLines(editor: Editor, outdent: boolean): boolean {
  const { selection } = editor.state
  const { $from, $to } = selection
  if ($from.parent.type.name !== 'codeBlock' || !$from.sameParent($to)) return false

  if (!outdent && selection.empty) return editor.commands.insertContent(INDENT)

  const blockStart = $from.start()
  const text = $from.parent.textContent
  const fromOffset = selection.from - blockStart
  const toOffset = selection.to - blockStart

  // Offsets (within the block's text) of the start of each touched line.
  const lineStarts = [fromOffset === 0 ? 0 : text.lastIndexOf('\n', fromOffset - 1) + 1]
  for (let i = text.indexOf('\n', fromOffset); i !== -1 && i + 1 < toOffset; i = text.indexOf('\n', i + 1)) {
    lineStarts.push(i + 1)
  }

  return editor.commands.command(({ tr }) => {
    // Last line first, so the earlier offsets stay valid. The selection is
    // mapped through each change, so it keeps covering the same text.
    for (const start of lineStarts.reverse()) {
      const pos = blockStart + start
      if (!outdent) {
        tr.insertText(INDENT, pos)
        continue
      }
      const line = text.slice(start)
      const remove = line.startsWith('\t') ? 1 : (line.match(/^ {1,4}/)?.[0].length ?? 0)
      if (remove) tr.delete(pos, pos + remove)
    }
    return true
  })
}

/**
 * The editor's `codeBlock` node. It's CodeBlockLowlight (same node name and
 * behaviour as the plain code block StarterKit ships, plus lowlight syntax
 * highlighting) with a Vue NodeView bolted on for the language picker.
 *
 * StarterKit's own `codeBlock` is disabled where the editor is configured, so
 * this is the single definition of that node.
 */
export const CodeBlock = CodeBlockLowlight.extend({
  // One above the default (100), so our Tab / Shift+Tab run before the list
  // items' (which would indent the whole list item when the code block sits in
  // one). Still below Paragraph (1000), which must stay the default block type.
  priority: 101,

  // Keep the base `language` attribute and add two per-block toggles, set from
  // the block's "More" menu. The saved JSON leaves out attributes at their
  // default (see serializeDoc), so a block only carries them when changed:
  //   lineNumbers  default false: stored as `true` on blocks that show numbers
  //   lineWrap     default true (blocks have always wrapped): stored as `false`
  //                on blocks that scroll long lines sideways instead
  addAttributes() {
    return {
      ...this.parent?.(),
      lineNumbers: {
        default: false,
        parseHTML: (element) => element.hasAttribute('data-line-numbers'),
        renderHTML: (attributes) => (attributes.lineNumbers ? { 'data-line-numbers': '' } : {}),
      },
      lineWrap: {
        default: true,
        parseHTML: (element) => element.getAttribute('data-line-wrap') !== 'false',
        renderHTML: (attributes) => (attributes.lineWrap ? {} : { 'data-line-wrap': 'false' }),
      },
    }
  },

  // Keep the base lowlight highlighting plugin and add the line-number widgets.
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), codeBlockLineNumbersPlugin(this.name)]
  },

  addNodeView() {
    return VueNodeViewRenderer(EditorCodeBlock)
  },

  // Keep the base shortcuts (Mod-Alt-C, leaving the block with Enter / arrows,
  // etc.) and add Tab / Shift+Tab indentation, which only acts inside a code block
  // (see indentCodeLines). The base extension's own Tab handling is off by default.
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Tab: ({ editor }) => indentCodeLines(editor, false),
      'Shift-Tab': ({ editor }) => indentCodeLines(editor, true),
    }
  },

  // Re-declare the base extension's two fence input rules (``` and ~~~) so that a
  // fence typed without an explicit language falls back to the language last
  // chosen this session, matching the slash-command behaviour (see suggestion.ts
  // / codeBlockLanguageStore). A language typed into the fence always wins.
  addInputRules() {
    const getAttributes = (match: RegExpMatchArray) => ({
      language: match[1] || useCodeBlockLanguageStore().lastLanguage,
    })
    return [
      textblockTypeInputRule({ find: backtickInputRegex, type: this.type, getAttributes }),
      textblockTypeInputRule({ find: tildeInputRegex, type: this.type, getAttributes }),
    ]
  },
}).configure({ lowlight })
