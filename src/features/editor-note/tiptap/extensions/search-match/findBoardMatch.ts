// Finds the board embedded in a note that a search most likely found it by. The text on a
// board isn't in the note, so the boards are read from the workspace store.

import type { Node as PMNode } from '@tiptap/pm/model'
import { activeWorkspaceStore } from '@/features/storage'
import { findWords } from '@/shared/searchWords'

async function boardText(ref: string): Promise<string> {
  try {
    const board = await activeWorkspaceStore().loadBoard(ref)
    const { shapes } = JSON.parse(board?.scene ?? '{}') as { shapes?: { text?: unknown }[] }
    return (Array.isArray(shapes) ? shapes : []).map((shape) => shape?.text).filter((text) => typeof text === 'string').join('\n')
  } catch (err) {
    console.error(`[search] couldn't read board ${ref}:`, err)
    return ''
  }
}

// The first board with the most of the wanted words, by the `src` of its block, or null
// when none has any.
export async function findBoardMatch(doc: PMNode, wanted: string[]): Promise<{ src: string, count: number } | null> {
  const refs: string[] = []
  doc.descendants((node) => {
    if (node.type.name === 'whiteboardBlock' && node.attrs.src) refs.push(node.attrs.src)
  })
  const texts = await Promise.all(refs.map(boardText))

  let best: { src: string, count: number } | null = null
  refs.forEach((src, i) => {
    const { count } = findWords(texts[i], wanted)
    if (count > (best?.count ?? 0)) best = { src, count }
  })
  return best
}
