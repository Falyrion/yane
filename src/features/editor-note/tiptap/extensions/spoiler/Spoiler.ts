// -----------------------------------------------------------------------------
// Spoiler extension
//
// Text hidden behind a dark bar, as in Discord, until it is revealed. A mark like
// bold, so it is saved in the note as `{ type: 'spoiler' }` on the text. Only the
// bubble menu sets it: there is no input rule or shortcut.
//
// Revealing is view state only, kept in a plugin as decorations and never written
// to the document, so it doesn't count as an edit, isn't undone and isn't saved. A
// spoiler is shown:
//   - while the selection touches it, so hidden text can always be edited
//   - once it has been clicked, until the note is opened again (the plugin state
//     starts empty each time a page is loaded, see resetEditorState)
// The class goes on the text inside the mark's span, so the styles find the span
// with :has() (see style/main.css).
//
// In Markdown it is written between `||`, Discord's syntax.
// -----------------------------------------------------------------------------

import { Mark, getMarkRange, mergeAttributes, type Range } from '@tiptap/core'
import type { MarkType, Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

// The class on revealed spoiler text.
export const SPOILER_REVEALED_CLASS = 'spoiler--revealed'

// What the reveal plugin keeps: the spoilers that were clicked.
export const spoilerRevealKey = new PluginKey<DecorationSet>('spoilerReveal')

function revealed(range: Range): Decoration {
  return Decoration.inline(range.from, range.to, { class: SPOILER_REVEALED_CLASS })
}

// The whole run of spoiler text at a position, also where part of it is bold or a
// link (which splits it into several text nodes).
export function spoilerRangeAt(doc: PMNode, pos: number, type: MarkType): Range | null {
  return getMarkRange(doc.resolve(pos), type) ?? null
}

// The spoilers the selection touches: the one the caret is in or next to, or every
// one a range selection covers part of.
export function selectedSpoilers(state: EditorState, type: MarkType): Range[] {
  const { from, to, empty } = state.selection
  if (empty) {
    const range = spoilerRangeAt(state.doc, from, type)
    return range ? [range] : []
  }
  const ranges: Range[] = []
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText || !type.isInSet(node.marks)) return
    const range = spoilerRangeAt(state.doc, pos, type)
    if (range && !ranges.some((r) => r.from === range.from && r.to === range.to)) ranges.push(range)
  })
  return ranges
}

export function createSpoilerRevealPlugin(type: MarkType): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: spoilerRevealKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        set = set.map(tr.mapping, tr.doc)
        const range = tr.getMeta(spoilerRevealKey) as Range | undefined
        if (range && set.find(range.from, range.to).length === 0) set = set.add(tr.doc, [revealed(range)])
        return set
      },
    },
    props: {
      decorations(state) {
        const set = spoilerRevealKey.getState(state)!
        const selected = selectedSpoilers(state, type)
        return selected.length > 0 ? set.add(state.doc, selected.map(revealed)) : set
      },
      // Reveals the clicked spoiler for good. Returns false so the click still
      // places the caret as usual. Links inside a hidden spoiler take no clicks (see
      // style/main.css), so a click on one lands here instead of opening it.
      handleClick(view, _pos, event) {
        const element = (event.target as HTMLElement | null)?.closest?.('[data-spoiler]')
        if (!element || !view.dom.contains(element)) return false
        const range = spoilerRangeAt(view.state.doc, view.posAtDOM(element, 0), type)
        if (range) view.dispatch(view.state.tr.setMeta(spoilerRevealKey, range))
        return false
      },
    },
  })
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    spoiler: {
      // Hides the selected text behind a spoiler bar, or shows it plainly again.
      toggleSpoiler: () => ReturnType
    }
  }
}

export const Spoiler = Mark.create({
  name: 'spoiler',

  // Above the link's 1000, so the spoiler ranks first among the marks and its span
  // wraps all the others (bold, links, colours): one bar over the whole run, and
  // the styles can hide everything inside it. Inline code excludes every other
  // mark, so code can't be a spoiler.
  priority: 1001,

  parseHTML() {
    return [{ tag: 'span[data-spoiler]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-spoiler': '', class: 'spoiler' }), 0]
  },

  renderMarkdown: (node, h) => `||${h.renderChildren(node)}||`,

  // Read back from `||text||` by the Markdown import. The text may hold other
  // formatting, but must not start or end with a space, as with `**bold**`.
  markdownTokenizer: {
    name: 'spoiler',
    level: 'inline',
    start: (src: string) => src.indexOf('||'),
    tokenize: (src, _tokens, lexer) => {
      const match = /^\|\|(?=\S)([\s\S]*?\S)\|\|/.exec(src)
      if (!match) return undefined
      return { type: 'spoiler', raw: match[0], text: match[1], tokens: lexer.inlineTokens(match[1]) }
    },
  },

  parseMarkdown: (token, h) => h.applyMark('spoiler', h.parseInline(token.tokens ?? [])),

  addCommands() {
    return {
      toggleSpoiler: () => ({ commands }) => commands.toggleMark(this.name),
    }
  },

  addProseMirrorPlugins() {
    return [createSpoilerRevealPlugin(this.type)]
  },
})
