import { connectorEnds, curveOf, isConnector, linkOf, linksToAny, withCurve, withEnd, withLink } from '@/features/editor-whiteboard/items/connector'
import { anchorDirection, anchorPoint, itemBounds } from '@/features/editor-whiteboard/items/registry'
import { tenth } from '@/features/editor-whiteboard/model/geometry'
import type { ArrowLink } from '@/features/editor-whiteboard/items/connector'
import type { AnchorSide, BoardItem } from '@/features/editor-whiteboard/items/types'
import type { Board, BoardOp } from '@/features/editor-whiteboard/model/board'

// Keeps arrows attached to the items they're linked to. An arrow's points are saved
// like any other item's, so this is about changing them in the same op as the item
// they follow: then one edit is one undo, and nothing has to work them out while
// drawing.
//
// An arrow attached at both ends curves between them, and goes by the closest sides of
// the two items that face each other, so it changes sides as they move. One attached
// at one end stays on the side it was given, and is straight.

const SIDES: AnchorSide[] = ['top', 'right', 'bottom', 'left']
const HANDLE_LENGTH = 0.4 // how far a curve leaves straight, as a part of the distance it covers
const MIN_CURVE_LENGTH = 1 // closer than this, there's nothing to curve
const SWITCH_MARGIN = 1 // a pair of sides has to be this much shorter to replace the current one

interface Port {
  side: AnchorSide
  x: number
  y: number
  dirX: number
  dirY: number
}

function portsOf(item: BoardItem): Port[] {
  const ports: Port[] = []
  for (const side of SIDES) {
    const point = anchorPoint(item, side)
    if (!point) return []
    const direction = anchorDirection(item, side)
    ports.push({ side, x: point.x, y: point.y, dirX: direction.x, dirY: direction.y })
  }
  return ports
}

// The closest two sides that face each other, or simply the closest two if none do, as
// when the items overlap. The sides in use win a near tie, so an arrow doesn't flip
// back and forth between two equally good pairs.
function closestPorts(a: BoardItem, b: BoardItem, current: [AnchorSide, AnchorSide]): [Port, Port] | null {
  let best: [Port, Port] | null = null
  let bestFacing = false
  let bestLength = Infinity
  for (const from of portsOf(a)) {
    for (const to of portsOf(b)) {
      const dx = to.x - from.x
      const dy = to.y - from.y
      const facing = from.dirX * dx + from.dirY * dy > 0 && to.dirX * -dx + to.dirY * -dy > 0
      const inUse = from.side === current[0] && to.side === current[1]
      const length = Math.hypot(dx, dy) - (inUse ? SWITCH_MARGIN : 0)
      if ((facing && !bestFacing) || (facing === bestFacing && length < bestLength)) {
        best = [from, to]
        bestFacing = facing
        bestLength = length
      }
    }
  }
  return best
}

// An arrow attached to both items, on their closest sides and curving between them.
// Comes back as the same object if it's already there.
function routed(arrow: BoardItem, start: ArrowLink, end: ArrowLink, a: BoardItem, b: BoardItem): BoardItem | null {
  const ports = closestPorts(a, b, [start.anchor, end.anchor])
  if (!ports) return null
  const [from, to] = ports
  const x0 = tenth(from.x)
  const y0 = tenth(from.y)
  const x1 = tenth(to.x)
  const y1 = tenth(to.y)

  const length = Math.hypot(x1 - x0, y1 - y0)
  const handle = length * HANDLE_LENGTH
  const curve = length < MIN_CURVE_LENGTH ? null : [
    tenth(x0 + from.dirX * handle),
    tenth(y0 + from.dirY * handle),
    tenth(x1 + to.dirX * handle),
    tenth(y1 + to.dirY * handle),
  ]

  const [ax, ay, bx, by] = connectorEnds(arrow)
  const current = curveOf(arrow)
  const sameCurve = curve && current ? curve.every((value, i) => value === current[i]) : curve === current
  if (ax === x0 && ay === y0 && bx === x1 && by === y1 && from.side === start.anchor && to.side === end.anchor && sameCurve) return arrow

  const placed = withEnd(withEnd(arrow, 'start', x0, y0), 'end', x1, y1)
  const linked = withLink(withLink(placed, 'start', { id: start.id, anchor: from.side }), 'end', { id: end.id, anchor: to.side })
  return withCurve(linked, curve)
}

// The arrows attached to any of these items. This walks the board, which is fine for
// something done once per edit or per drag.
export function arrowsLinkedTo(board: Board, ids: { has(id: string): boolean }): BoardItem[] {
  const out: BoardItem[] = []
  for (const item of board.scene.items as BoardItem[]) {
    if (item && isConnector(item) && linksToAny(item, ids) && board.get(item.id) === item) out.push(item)
  }
  return out
}

// An arrow with its linked ends moved onto their anchors, given where items are. An end
// whose item can't be found stays where it was, and an arrow already in place comes
// back as the same object.
export function followLinks(arrow: BoardItem, itemById: (id: string) => BoardItem | undefined): BoardItem {
  const startLink = linkOf(arrow, 'start')
  const endLink = linkOf(arrow, 'end')
  const startItem = startLink ? itemById(startLink.id) : undefined
  const endItem = endLink ? itemById(endLink.id) : undefined
  if (startLink && endLink && startItem && endItem && startItem.id !== endItem.id) {
    const both = routed(arrow, startLink, endLink, startItem, endItem)
    if (both) return both
  }

  let out = withCurve(arrow, null)
  const [x0, y0, x1, y1] = connectorEnds(arrow)
  for (const [end, x, y, link, item] of [['start', x0, y0, startLink, startItem], ['end', x1, y1, endLink, endItem]] as const) {
    const point = link && item ? anchorPoint(item, link.anchor) : null
    if (point && (tenth(point.x) !== x || tenth(point.y) !== y)) out = withEnd(out, end, point.x, point.y)
  }
  return out
}

// A just-opened board's items, with arrows brought up to date with the items they're
// attached to, which a board saved before arrows curved needs. Damaged items are left
// alone, and without any such arrows this comes back as the same list.
export function withArrowsRouted(items: BoardItem[]): BoardItem[] {
  const isAttached = (item: BoardItem) => !!item && isConnector(item) && !!linkOf(item, 'start') && !!linkOf(item, 'end')
  if (!items.some(isAttached)) return items
  const usable = new Map<string, BoardItem>()
  for (const item of items) {
    if (itemBounds(item)) usable.set(item.id, item)
  }
  return items.map((item) => (isAttached(item) && itemBounds(item) ? followLinks(item, (id) => usable.get(id)) : item))
}

// The same edit, along with what it means for arrows. Every edit to the board's items
// passes through here, so a tool can't forget them: changed items take their arrows
// along, and removed ones let go of theirs, which stay where they are.
export function withArrowsFollowing(board: Board, op: BoardOp): BoardOp {
  if (op.kind === 'replace') {
    const changed = new Map(op.items.map((item) => [item.id, item]))
    const itemById = (id: string) => changed.get(id) ?? board.get(id)
    for (const arrow of arrowsLinkedTo(board, new Set(changed.keys()))) {
      const current = changed.get(arrow.id) ?? arrow
      const followed = followLinks(current, itemById)
      if (followed !== current) changed.set(arrow.id, followed)
    }
    return { kind: 'replace', items: [...changed.values()] }
  }

  if (op.kind === 'remove') {
    const removed = new Set(op.ids)
    const freed = arrowsLinkedTo(board, removed)
      .filter((arrow) => !removed.has(arrow.id))
      .map((arrow) => lettingGoOf(arrow, removed))
    return freed.length > 0 ? { kind: 'batch', ops: [{ kind: 'replace', items: freed }, op] } : op
  }

  return op
}

function lettingGoOf(arrow: BoardItem, removed: Set<string>): BoardItem {
  let out = arrow
  for (const end of ['start', 'end'] as const) {
    const link = linkOf(arrow, end)
    if (link && removed.has(link.id)) out = withLink(out, end, null)
  }
  return out
}
