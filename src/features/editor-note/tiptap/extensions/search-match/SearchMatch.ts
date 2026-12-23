// -----------------------------------------------------------------------
// SearchMatch extension
//
// Marks the words a search found when the note is opened from its results (see
// TipTapEditor's showSearchMatch). Equations, diagrams and other blocks that don't show
// their text as such get a ring instead. Decorations only, so nothing of it is saved.
//
// The marks stay while reading and scrolling. They go with the next click or edit, and
// when the note is opened again (the plugin state starts empty then).
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { NoteMatch } from './findMatch'

export const searchMatchKey = new PluginKey<DecorationSet>('searchMatch')

// Marks `match` and puts the caret at it, so it is where writing goes on. Text in a spoiler
// is shown by that too.
export function markMatch(state: EditorState, match: NoteMatch): Transaction {
  const { tr } = state
  if (match.inText) tr.setSelection(TextSelection.create(tr.doc, match.ranges[0].from))
  return tr.setMeta(searchMatchKey, match)
}

export function createSearchMatchPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: searchMatchKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, marks) {
        const match = tr.getMeta(searchMatchKey) as NoteMatch | undefined
        if (match) {
          return DecorationSet.create(tr.doc, match.ranges.map(({ from, to, node }) => (node
            ? Decoration.node(from, to, { class: 'search-match-node' })
            : Decoration.inline(from, to, { class: 'search-match' }))))
        }
        if (marks === DecorationSet.empty) return marks
        // Changes outside the undo history are the editor's own, such as heading ids.
        const edited = tr.docChanged && tr.getMeta('addToHistory') !== false
        if (edited || tr.selectionSet) return DecorationSet.empty
        return marks.map(tr.mapping, tr.doc)
      },
    },
    props: {
      decorations(state) {
        return searchMatchKey.getState(state)
      },
    },
  })
}

export const SearchMatch = Extension.create({
  name: 'searchMatch',

  addProseMirrorPlugins() {
    return [createSearchMatchPlugin()]
  },
})
