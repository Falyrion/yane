import { itemBounds } from '@/features/editor-whiteboard/items/registry'
import type { Board, BoardOp } from '@/features/editor-whiteboard/model/board'
import type { Box } from '@/features/editor-whiteboard/model/geometry'

// Edits that change z-order. Each returns null when the items are already there, so
// nothing lands in the undo history. A group keeps its own order, and closes up.

type Placed = { id: string, rank: number }

function placed(board: Board, ids: Iterable<string>): Placed[] {
  const out: Placed[] = []
  for (const id of ids) {
    const rank = board.rankOf(id)
    if (rank !== undefined) out.push({ id, rank })
  }
  return out.sort((a, b) => a.rank - b.rank)
}

// The group placed from `start` upward, unless that's where it already is.
function placeAt(group: Placed[], start: number): BoardOp | null {
  if (group.length === 0 || group.every(({ rank }, i) => rank === start + i)) return null
  return { kind: 'reorder', entries: group.map(({ id }, i) => ({ id, index: start + i })) }
}

export function bringToFront(board: Board, ids: Iterable<string>): BoardOp | null {
  const group = placed(board, ids)
  return placeAt(group, board.scene.items.length - group.length)
}

export function sendToBack(board: Board, ids: Iterable<string>): BoardOp | null {
  return placeAt(placed(board, ids), 0)
}

// Moving by one place in a list of 50,000 changes nothing you can see, so a step
// goes past the next item that actually overlaps the group.
function overlapping(board: Board, group: Placed[]): number[] {
  const members = new Set(group.map(({ id }) => id))
  const ranks: number[] = []
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const { id } of group) {
    const bounds = itemBounds(board.get(id)!)!
    box.x0 = Math.min(box.x0, bounds.x0)
    box.y0 = Math.min(box.y0, bounds.y0)
    box.x1 = Math.max(box.x1, bounds.x1)
    box.y1 = Math.max(box.y1, bounds.y1)
  }
  for (const item of board.itemsIn(box)) {
    if (!members.has(item.id)) ranks.push(board.rankOf(item.id)!)
  }
  return ranks
}

export function bringForward(board: Board, ids: Iterable<string>): BoardOp | null {
  const group = placed(board, ids)
  if (group.length === 0) return null
  const top = group[group.length - 1].rank
  const above = overlapping(board, group).filter((rank) => rank > top)
  if (above.length === 0) return null
  // With the group taken out, everything above it sits that many places lower.
  return placeAt(group, Math.min(...above) - group.length + 1)
}

export function sendBackward(board: Board, ids: Iterable<string>): BoardOp | null {
  const group = placed(board, ids)
  if (group.length === 0) return null
  const below = overlapping(board, group).filter((rank) => rank < group[0].rank)
  if (below.length === 0) return null
  return placeAt(group, Math.max(...below))
}
