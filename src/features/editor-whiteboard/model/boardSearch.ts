import { itemBounds } from '@/features/editor-whiteboard/items/registry'
import { findWords, typedWords } from '@/shared/searchWords'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'

// The item a search for `typed` most likely found the board by: the first one with the most
// of the words in its text. Null when none has any.
export function findItem(items: BoardItem[], typed: string): BoardItem | null {
  const wanted = typedWords(typed)
  let best: BoardItem | null = null
  let most = 0
  for (const item of items) {
    if (typeof item?.text !== 'string') continue
    const { count } = findWords(item.text, wanted)
    if (count <= most || !itemBounds(item)) continue
    best = item
    most = count
  }
  return best
}
