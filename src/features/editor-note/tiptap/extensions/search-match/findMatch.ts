// Finds the place in a note that a search most likely found it by.

import type { Node as PMNode } from '@tiptap/pm/model'
import { findWords } from '@/shared/searchWords'

export interface NoteMatch {
  // How many of the wanted words are there.
  count: number
  // What to mark: words, or whole nodes that don't show their text as such. In order.
  ranges: { from: number, to: number, node: boolean }[]
  // It is in a line of text, where the caret can go.
  inText: boolean
}

// The text that a node keeps in its attributes, as the search index reads it (note_text in
// src-tauri/src/search/text.rs).
function attributeText(node: PMNode): string {
  const { attrs } = node
  switch (node.type.name) {
    case 'inlineMath':
    case 'blockMath':
      return attrs.latex ?? ''
    case 'mermaidBlock':
      return attrs.code ?? ''
    case 'pdfBlock':
      return attrs.name ?? ''
    case 'timelineBlock': {
      const items: { title?: string }[] = Array.isArray(attrs.items) ? attrs.items : []
      return [attrs.title, ...items.map((item) => item?.title)].filter(Boolean).join('\n')
    }
    default:
      return ''
  }
}

// A match in one line of text at `pos`: its words, and the equations in it.
function matchInText(block: PMNode, pos: number, wanted: string[]): NoteMatch {
  // A character for every position in the block, so places in the text are places in the note.
  let text = ''
  const math: { at: number, latex: string }[] = []
  block.descendants((child, at) => {
    text = text.padEnd(at, ' ')
    if (child.isText) text += child.text
    else if (child.type.name === 'inlineMath') math.push({ at, latex: attributeText(child) })
  })

  const start = pos + 1
  const { words } = findWords(text, wanted)
  const equations = math.filter(({ latex }) => findWords(latex, wanted).count > 0)
  return {
    count: findWords([text, ...equations.map(({ latex }) => latex)].join('\n'), wanted).count,
    ranges: [
      ...words.map((word) => ({ from: start + word.start, to: start + word.end, node: false })),
      ...equations.map(({ at }) => ({ from: start + at, to: start + at + 1, node: true })),
    ].sort((a, b) => a.from - b.from),
    inText: true,
  }
}

export function nodeMatch(node: PMNode, pos: number, count: number): NoteMatch {
  return { count, ranges: [{ from: pos, to: pos + node.nodeSize, node: true }], inText: false }
}

// The first block with the most of the wanted words, or null when none has any.
export function findMatch(doc: PMNode, wanted: string[]): NoteMatch | null {
  let best: NoteMatch | null = null
  doc.descendants((node, pos) => {
    if (best?.count === wanted.length) return false
    const match = node.isTextblock
      ? matchInText(node, pos, wanted)
      : nodeMatch(node, pos, findWords(attributeText(node), wanted).count)
    if (match.count > (best?.count ?? 0)) best = match
    return !node.isTextblock
  })
  return best
}
