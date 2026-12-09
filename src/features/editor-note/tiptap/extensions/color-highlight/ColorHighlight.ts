// -----------------------------------------------------------------------
// ColorHighlight extension
//
// Shows a small colour swatch in front of every colour code in the note
// (#fff, #A975FF, #80cbc4aa, etc.; see colorMatches.ts), in text, headings, lists,
// inline code and code blocks alike. The swatch is a decoration: it's drawn by
// CSS (.color-swatch in main.css) and never becomes part of the note, so saving,
// export, copy and undo don't see it.
//
// Kept up to date per block. The full note is searched once, when the editor
// starts (or the document is replaced, which changes everything). After that,
// each edit moves the existing swatches along with the text (DecorationSet.map)
// and searches again only the text blocks the edit touched: their old swatches
// are dropped and found anew. Every other block keeps its swatches untouched, so
// typing costs the same in a short note and a very long one. Transactions that
// don't change the document (cursor moves, selection) reuse the set as it is.
// -----------------------------------------------------------------------

import { Extension, getChangedRanges } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { findColorCodes } from './colorMatches'

export const colorHighlightKey = new PluginKey<DecorationSet>('colorHighlight')

// Swatches for one text block (a paragraph, heading, code block, etc.) at `pos`.
// Searches each of its text pieces; a code split by formatting (half bold) is
// two pieces and isn't found, which is rare enough to accept.
function blockSwatches(block: PMNode, pos: number): Decoration[] {
  const decorations: Decoration[] = []
  block.forEach((child, offset) => {
    if (!child.isText || !child.text) return
    const start = pos + 1 + offset
    for (const match of findColorCodes(child.text)) {
      decorations.push(Decoration.inline(start + match.from, start + match.to, {
        class: 'color-swatch',
        style: `--_swatch-color: ${match.color}`,
      }))
    }
  })
  return decorations
}

function allSwatches(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    decorations.push(...blockSwatches(node, pos))
    return false
  })
  return DecorationSet.create(doc, decorations)
}

// Text blocks the edit touched, by position in the new document. Each changed
// range is widened by one on both sides, so a deletion that left an empty range
// between two blocks (a join) still finds the block around it.
function touchedBlocks(doc: PMNode, ranges: { from: number, to: number }[]): Map<number, PMNode> {
  const blocks = new Map<number, PMNode>()
  for (const { from, to } of ranges) {
    doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, to + 1), (node, pos) => {
      if (!node.isTextblock) return true
      blocks.set(pos, node)
      return false
    })
  }
  return blocks
}

export function createColorHighlightPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: colorHighlightKey,
    state: {
      init: (_, { doc }) => allSwatches(doc),
      apply(tr, swatches) {
        if (!tr.docChanged) return swatches

        let next = swatches.map(tr.mapping, tr.doc)
        const ranges = getChangedRanges(tr).map((change) => change.newRange)
        for (const [pos, block] of touchedBlocks(tr.doc, ranges)) {
          const end = pos + block.nodeSize
          next = next.remove(next.find(pos, end)).add(tr.doc, blockSwatches(block, pos))
        }
        return next
      },
    },
    props: {
      decorations(state) {
        return colorHighlightKey.getState(state)
      },
    },
  })
}

export const ColorHighlight = Extension.create({
  name: 'colorHighlight',

  addProseMirrorPlugins() {
    return [createColorHighlightPlugin()]
  },
})
