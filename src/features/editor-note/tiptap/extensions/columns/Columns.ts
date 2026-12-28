// -----------------------------------------------------------------------
// Columns
//
// Blocks side by side: a `columnList` holds two to MAX_COLUMNS `column`s, and each column
// holds blocks like the note itself does. style/main.css lays them out (below each other
// on narrow screens), by the `width` of each column, which is relative to the others: 1 is
// an equal share. ColumnView has the strip between two columns that changes it.
//
// Columns only sit directly in the note, never in a list, callout, table or another
// column. The schema sees to that, so pasting and dragging can't get around it:
// `columnList` isn't in the `block` group that those take, and NoteDocument is the
// one node that allows it.
//
// An empty column can't be seen, so there are none: new ones start with a text, and a
// column without content goes as soon as the caret isn't in it (see the plugin below).
// Until then it stays, so its text can be deleted and written anew. Backspace in it, or
// deleting its last block from the block's menu (see blockActions), removes it at once.
// Once a single column is left, its blocks move back into the note.
// -----------------------------------------------------------------------

import { Node, mergeAttributes } from '@tiptap/core'
import type { Editor } from '@tiptap/core'
import { Document } from '@tiptap/extension-document'
import { Fragment, Slice, type Node as ProseMirrorNode, type ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceAroundStep } from '@tiptap/pm/transform'

import { createColumnView } from './ColumnView'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    columnList: {
      /**
       * Turn the caret's block into columns, one for each text. The block goes into the
       * first column, and keeps its own text if it has any. Takes 2 to MAX_COLUMNS texts.
       */
      setColumns: (texts: string[]) => ReturnType
    }
  }
}

// The most columns a layout can have. More would be too narrow to write in.
export const MAX_COLUMNS = 3

// How deep a column is: the note, its column list, the column.
const COLUMN_DEPTH = 2

export const NoteDocument = Document.extend({
  content: '(block | columnList)+',
})

// The column around a position, or null outside of columns.
function columnAround($pos: ResolvedPos): { pos: number; node: ProseMirrorNode } | null {
  if ($pos.depth < COLUMN_DEPTH || $pos.node(COLUMN_DEPTH).type.name !== 'column') return null
  return { pos: $pos.before(COLUMN_DEPTH), node: $pos.node(COLUMN_DEPTH) }
}

export function isEmptyLine(block: ProseMirrorNode): boolean {
  return ['paragraph', 'heading'].includes(block.type.name) && block.content.size === 0
}

// Whether a column has nothing in it to see: only empty lines.
function isEmptyColumn(column: ProseMirrorNode): boolean {
  return column.children.every(isEmptyLine)
}

// Whether the caret is in a block that can become columns: one directly in the note.
export function canSetColumns({ state }: Pick<Editor, 'state'>): boolean {
  const { $from, $to } = state.selection
  return $from.depth === 1 && $from.parent.isTextblock && $from.sameParent($to)
}

// Removes the empty columns the selection isn't in, then every layout that is left with
// one column: its blocks move into the note. That step keeps them in place, so a caret in
// them stays where it is.
function tidyColumns({ doc, selection, tr }: EditorState): Transaction {
  const lists: { node: ProseMirrorNode; pos: number }[] = []
  doc.forEach((node, pos) => {
    if (node.type.name === 'columnList') lists.push({ node, pos })
  })

  // Last first, so the positions before a change stay valid.
  for (const { node: list, pos: listPos } of lists.reverse()) {
    const empty: { from: number; to: number }[] = []
    list.forEach((column, offset) => {
      const from = listPos + 1 + offset
      const to = from + column.nodeSize
      const selected = selection.from < to && selection.to > from
      if (!selected && isEmptyColumn(column)) empty.push({ from, to })
    })
    // With nothing in any of them, one stays to become an empty line.
    if (empty.length === list.childCount) empty.shift()
    for (const { from, to } of empty.reverse()) tr.delete(from, to)

    if (list.childCount - empty.length === 1) {
      const end = listPos + tr.doc.nodeAt(listPos)!.nodeSize
      tr.step(new ReplaceAroundStep(listPos, end, listPos + COLUMN_DEPTH, end - COLUMN_DEPTH, Slice.empty, 0, true))
    }
  }
  return tr
}

// Tidies after every change and whenever the caret moves.
export function columnCleanup(): Plugin {
  return new Plugin({
    key: new PluginKey('columnCleanup'),
    appendTransaction(_transactions, _before, state) {
      const tr = tidyColumns(state)
      return tr.docChanged ? tr : null
    },
  })
}

// Removes the column the caret is in when all it has is an empty line, and puts the caret
// at the end of what comes before it.
export function deleteEmptyColumn(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  const { $from, empty } = state.selection
  const column = columnAround($from)
  if (!empty || !column || column.node.childCount > 1 || !isEmptyColumn(column.node)) return false

  if (dispatch) {
    const tr = state.tr.delete(column.pos, column.pos + column.node.nodeSize)
    dispatch(tr.setSelection(Selection.near(tr.doc.resolve(column.pos), -1)).scrollIntoView())
  }
  return true
}

export const Column = Node.create({
  name: 'column',
  content: 'block+',
  // Backspace, Delete and Enter at a column's edge stay within it.
  isolating: true,
  selectable: false,

  addAttributes() {
    return {
      width: {
        default: 1,
        parseHTML: (element) => {
          const width = Number(element.getAttribute('data-width'))
          return Number.isFinite(width) && width > 0 ? width : 1
        },
        renderHTML: ({ width }) => (width === 1 ? {} : { 'data-width': width }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="column"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'column', class: 'note-column' }), 0]
  },

  addNodeView() {
    return createColumnView
  },
})

export const ColumnList = Node.create({
  name: 'columnList',
  // One column is allowed so that deleting never has to fill in an empty one; the
  // cleanup unwraps it right after.
  content: `column{1,${MAX_COLUMNS}}`,
  isolating: true,
  selectable: false,

  parseHTML() {
    return [{ tag: 'div[data-type="columnList"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'columnList', class: 'note-columns' }), 0]
  },

  addCommands() {
    return {
      setColumns: (texts) => ({ state, tr, dispatch }) => {
        if (texts.length < 2 || texts.length > MAX_COLUMNS || !canSetColumns({ state })) return false
        if (dispatch) {
          const { schema } = state
          const { column, paragraph } = schema.nodes
          const { $from } = tr.selection
          const block = $from.parent
          const [first, ...others] = texts.map((text) => schema.text(text))
          const start = block.content.size > 0 ? block : block.copy(Fragment.from(first))
          const columns = [start, ...others.map((text) => paragraph.create(null, text))]

          const pos = $from.before()
          tr.replaceWith(pos, $from.after(), this.type.create(null, columns.map((content) => column.create(null, content))))
          // At the end of the first column's text.
          tr.setSelection(TextSelection.create(tr.doc, pos + COLUMN_DEPTH + 1 + start.content.size))
        }
        return true
      },
    }
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => deleteEmptyColumn(this.editor.state, this.editor.view.dispatch),
    }
  },

  addProseMirrorPlugins() {
    return [columnCleanup()]
  },
})
