import { describe, expect, it } from 'vitest'
import { connectorEnds, curveOf, linkOf, makeConnector, withLink } from '@/features/editor-whiteboard/items/connector'
import { anchorPoint, isLinkable, moveItem, pointBesideBox } from '@/features/editor-whiteboard/items/registry'
import { makeBoxShape } from '@/features/editor-whiteboard/items/shapes'
import { makeText } from '@/features/editor-whiteboard/items/text'
import { Board } from '@/features/editor-whiteboard/model/board'
import { arrowsLinkedTo, followLinks, withArrowsFollowing, withArrowsRouted } from './links'
import type { BoardItem, ItemStyle } from '@/features/editor-whiteboard/items/types'
import type { BoardOp } from '@/features/editor-whiteboard/model/board'
import type { Scene } from '@/features/editor-whiteboard/model/scene'

const STYLE: ItemStyle = { stroke: '#fff', strokeWidth: 2, lineStyle: 'solid' }

const shape = (id: string, type: string, x = 0, y = 0, w = 100, h = 100) => makeBoxShape(id, type, x, y, x + w, y + h, STYLE)

// An arrow from the right of `a` at (100, 50) to the left of `b` at (300, 50).
function linkedArrow(id = 'arrow'): BoardItem {
  const arrow = makeConnector(id, 'arrow', 100, 50, 300, 50, STYLE)
  return withLink(withLink(arrow, 'start', { id: 'a', anchor: 'right' }), 'end', { id: 'b', anchor: 'left' })
}

function open(...items: BoardItem[]) {
  return new Board({ version: 1, settings: {}, items } as Scene)
}

const board2 = () => open(shape('a', 'rect'), shape('b', 'rect', 300), linkedArrow())

describe('anchors', () => {
  it('sits in the middle of each side of a box', () => {
    const item = shape('a', 'rect', 10, 20, 100, 40)
    expect(anchorPoint(item, 'top')).toEqual({ x: 60, y: 20 })
    expect(anchorPoint(item, 'right')).toEqual({ x: 110, y: 40 })
    expect(anchorPoint(item, 'bottom')).toEqual({ x: 60, y: 60 })
    expect(anchorPoint(item, 'left')).toEqual({ x: 10, y: 40 })
  })

  it('stays on a triangle, whose sides slant in', () => {
    const item = shape('a', 'triangle')
    expect(anchorPoint(item, 'right')).toEqual({ x: 75, y: 50 })
    expect(anchorPoint(item, 'left')).toEqual({ x: 25, y: 50 })
  })

  it('stays on a star, whose bottom is a notch', () => {
    const item = shape('a', 'star')
    expect(anchorPoint(item, 'top')).toEqual({ x: 50, y: 0 })
    const bottom = anchorPoint(item, 'bottom')!
    expect(bottom.x).toBeCloseTo(50)
    expect(bottom.y).toBeCloseTo(70)
  })

  it('turns with the item', () => {
    const item = { ...shape('a', 'rect'), rotation: 90 }
    const top = anchorPoint(item, 'top')!
    expect(top.x).toBeCloseTo(100)
    expect(top.y).toBeCloseTo(50)
    const beside = pointBesideBox(item, 'top', 10)
    expect(beside.x).toBeCloseTo(110)
    expect(beside.y).toBeCloseTo(50)
  })

  it('exists on shapes, text and images, and not on pens or connectors', () => {
    expect(isLinkable(shape('a', 'hexagon'))).toBe(true)
    expect(isLinkable(makeText('t', 'hi', 0, 0, 20, '#fff'))).toBe(true)
    expect(isLinkable({ id: 'i', type: 'image', x: 0, y: 0, w: 1, h: 1, src: 'a.png' })).toBe(true)
    expect(isLinkable({ id: 'p', type: 'pen', x: 0, y: 0, w: 1, h: 1 })).toBe(false)
    expect(isLinkable(linkedArrow())).toBe(false)
    expect(isLinkable({ id: 'u', type: 'future', x: 0, y: 0, w: 1, h: 1 })).toBe(false)
  })
})

describe('links', () => {
  it('ignores a link that makes no sense', () => {
    const arrow = makeConnector('arrow', 'arrow', 0, 0, 10, 10, STYLE)
    expect(linkOf({ ...arrow, startLink: 'a' }, 'start')).toBeNull()
    expect(linkOf({ ...arrow, startLink: { id: 'a', anchor: 'middle' } }, 'start')).toBeNull()
    expect(linkOf({ ...arrow, startLink: { id: 3, anchor: 'top' } }, 'start')).toBeNull()
    expect(linkOf({ ...arrow, startLink: { id: 'a', anchor: 'top' } }, 'start')).toEqual({ id: 'a', anchor: 'top' })
  })

  it('finds the arrows attached to an item', () => {
    const board = board2()
    expect(arrowsLinkedTo(board, new Set(['a'])).map((item) => item.id)).toEqual(['arrow'])
    expect(arrowsLinkedTo(board, new Set(['arrow']))).toEqual([])
  })

  it('leaves an arrow in place as the same object', () => {
    const board = board2()
    const arrow = followLinks(board.get('arrow')!, (id) => board.get(id))
    expect(arrow).not.toBe(board.get('arrow'))
    expect(followLinks(arrow, (id) => board.get(id))).toBe(arrow)
  })

  it('leaves an end alone when its item is missing', () => {
    const board = open(shape('b', 'rect', 300), linkedArrow())
    const moved = moveItem(board.get('b')!, 0, 50)
    const arrow = followLinks(board.get('arrow')!, (id) => (id === 'b' ? moved : board.get(id)))
    expect(connectorEnds(arrow)).toEqual([100, 50, 300, 100])
    expect(linkOf(arrow, 'start')).toEqual({ id: 'a', anchor: 'right' })
  })
})

describe('an arrow attached at both ends', () => {
  // Where the arrow goes with `a` at the origin and `b` at this position.
  function routedTo(x: number, y: number, arrow = linkedArrow(), b = shape('b', 'rect', x, y)) {
    const items = new Map([['a', shape('a', 'rect')], ['b', b]])
    return followLinks(arrow, (id) => items.get(id))
  }
  const sides = (arrow: BoardItem) => [linkOf(arrow, 'start')?.anchor, linkOf(arrow, 'end')?.anchor]

  it('leaves each side straight out and curves between them', () => {
    const arrow = routedTo(300, 200)
    expect(sides(arrow)).toEqual(['right', 'left'])
    expect(connectorEnds(arrow)).toEqual([100, 50, 300, 250])
    const [cx0, cy0, cx1, cy1] = curveOf(arrow)!
    expect(cy0).toBe(50)
    expect(cx0).toBeGreaterThan(100)
    expect(cy1).toBe(250)
    expect(cx1).toBeLessThan(300)
  })

  it('curves harder the further apart its items are', () => {
    const handle = (arrow: BoardItem) => curveOf(arrow)![0] - connectorEnds(arrow)[0]
    expect(handle(routedTo(800, 0))).toBeGreaterThan(handle(routedTo(300, 0)))
  })

  it.each([
    ['right', 300, 0, ['right', 'left']],
    ['left', -300, 0, ['left', 'right']],
    ['below', 0, 300, ['bottom', 'top']],
    ['above', 0, -300, ['top', 'bottom']],
  ])('uses the facing sides with the other item to the %s', (_name, x, y, expected) => {
    expect(sides(routedTo(x as number, y as number))).toEqual(expected)
  })

  it('goes around a corner when that is shortest', () => {
    const corner = routedTo(300, 300)
    expect(sides(corner)).toEqual(['right', 'top'])
    expect(connectorEnds(corner)).toEqual([100, 50, 350, 300])
    const [cx0, cy0, cx1, cy1] = curveOf(corner)!
    expect(cx0).toBeGreaterThan(100)
    expect(cy0).toBe(50)
    expect(cx1).toBe(350)
    expect(cy1).toBeLessThan(300)
  })

  it('stays on its sides in a tie, instead of flipping between them', () => {
    // Exactly diagonal, right-to-top and bottom-to-left are equally long.
    const otherPair = withLink(withLink(linkedArrow(), 'start', { id: 'a', anchor: 'bottom' }), 'end', { id: 'b', anchor: 'left' })
    expect(sides(routedTo(300, 300, otherPair))).toEqual(['bottom', 'left'])
    expect(sides(routedTo(300, 300, routedTo(300, 300)))).toEqual(['right', 'top'])
  })

  it('uses the closest sides when none face each other, as with items on top of each other', () => {
    const arrow = routedTo(10, 10)
    expect(connectorEnds(arrow)).toHaveLength(4)
    expect(linkOf(arrow, 'start')).not.toBeNull()
    expect(sides(arrow)).toEqual(['top', 'top'])
  })

  it('follows a turned item, leaving it the way that side now faces', () => {
    const turned = { ...shape('b', 'rect', 300, 0), rotation: 90 }
    const arrow = routedTo(0, 0, linkedArrow(), turned)
    // Turned a quarter clockwise, b's bottom is on its left, facing a.
    expect(sides(arrow)).toEqual(['right', 'bottom'])
    expect(connectorEnds(arrow)[2]).toBeCloseTo(300)
    expect(curveOf(arrow)![3]).toBeCloseTo(50)
    expect(curveOf(arrow)![2]).toBeLessThan(300)
  })

  it('is straight again once an end lets go', () => {
    const arrow = withLink(routedTo(300, 200), 'end', null)
    expect(curveOf(arrow)).toBeNull()
    expect(connectorEnds(arrow)).toEqual([100, 50, 300, 250])
  })

  it('is straight while one of its items is missing', () => {
    const curved = routedTo(300, 200)
    const a = shape('a', 'rect')
    expect(curveOf(followLinks(curved, (id) => (id === 'a' ? a : undefined)))).toBeNull()
  })

  it('stays straight when both ends are on the same item', () => {
    const arrow = withLink(linkedArrow(), 'end', { id: 'a', anchor: 'left' })
    expect(curveOf(followLinks(arrow, () => shape('a', 'rect')))).toBeNull()
  })

  it('changes in one undo with the item it follows', () => {
    const board = board2()
    board.apply(withArrowsFollowing(board, { kind: 'replace', items: [moveItem(board.get('b')!, -300, 300)] }))
    const arrow = board.get('arrow')!
    expect(sides(arrow)).toEqual(['bottom', 'top'])
    expect(curveOf(arrow)).not.toBeNull()
    board.undo()
    expect(sides(board.get('arrow')!)).toEqual(['right', 'left'])
    expect(curveOf(board.get('arrow')!)).toBeNull()
  })

  it('loses its curve when it is removed from one of its items', () => {
    const board = open(shape('a', 'rect'), shape('b', 'rect', 300), routedTo(300, 0))
    board.apply(withArrowsFollowing(board, { kind: 'remove', ids: ['b'] }))
    expect(curveOf(board.get('arrow')!)).toBeNull()
  })
})

describe('withArrowsRouted', () => {
  const items = () => [shape('a', 'rect'), shape('b', 'rect', 0, 300), linkedArrow()]

  it('brings the arrows of an older board up to date', () => {
    const [, , arrow] = withArrowsRouted(items())
    expect(curveOf(arrow)).not.toBeNull()
    expect(linkOf(arrow, 'start')?.anchor).toBe('bottom')
    expect(linkOf(arrow, 'end')?.anchor).toBe('top')
  })

  it('hands back the same list when there are no such arrows', () => {
    const list = [shape('a', 'rect'), makeConnector('c', 'arrow', 0, 0, 10, 10, STYLE)]
    expect(withArrowsRouted(list)).toBe(list)
  })

  it('leaves damaged items alone', () => {
    const damagedArrow = { ...linkedArrow(), x: 'oops' } as unknown as BoardItem
    const damagedItem = { ...shape('b', 'rect'), w: Number.NaN }
    const [, , arrow, ...rest] = withArrowsRouted([shape('a', 'rect'), damagedItem, linkedArrow(), damagedArrow])
    expect(curveOf(arrow)).toBeNull()
    expect(rest[0]).toBe(damagedArrow)
  })

  it('survives items that are not items', () => {
    const list = [null, linkedArrow(), shape('a', 'rect')] as unknown as BoardItem[]
    expect(withArrowsRouted(list)).toHaveLength(3)
  })
})

describe('withArrowsFollowing', () => {
  it('moves an arrow along with the item it is attached to', () => {
    const board = board2()
    board.apply(withArrowsFollowing(board, { kind: 'replace', items: [moveItem(board.get('b')!, 100, 40)] }))
    expect(connectorEnds(board.get('arrow')!)).toEqual([100, 50, 400, 90])
  })

  it('makes the item and its arrows one undo', () => {
    const board = board2()
    const before = JSON.stringify(board.scene.items)
    board.apply(withArrowsFollowing(board, { kind: 'replace', items: [moveItem(board.get('b')!, 100, 40)] }))
    const after = JSON.stringify(board.scene.items)
    expect(after).not.toBe(before)
    board.undo()
    expect(JSON.stringify(board.scene.items)).toBe(before)
    board.redo()
    expect(JSON.stringify(board.scene.items)).toBe(after)
  })

  it('lets go of a removed item and leaves the arrow where it is', () => {
    const board = board2()
    board.apply(withArrowsFollowing(board, { kind: 'remove', ids: ['b'] }))
    const arrow = board.get('arrow')!
    expect(connectorEnds(arrow)).toEqual([100, 50, 300, 50])
    expect(linkOf(arrow, 'end')).toBeNull()
    expect(linkOf(arrow, 'start')).toEqual({ id: 'a', anchor: 'right' })
  })

  it('brings the link back when the removal is undone', () => {
    const board = board2()
    const before = JSON.stringify(board.scene.items)
    board.apply(withArrowsFollowing(board, { kind: 'remove', ids: ['b'] }))
    board.undo()
    expect(JSON.stringify(board.scene.items)).toBe(before)
    expect(linkOf(board.get('arrow')!, 'end')).toEqual({ id: 'b', anchor: 'left' })
  })

  it('removes an arrow along with its item without touching it first', () => {
    const board = board2()
    const op = withArrowsFollowing(board, { kind: 'remove', ids: ['b', 'arrow'] })
    expect(op).toEqual({ kind: 'remove', ids: ['b', 'arrow'] })
  })

  it('passes on edits that have nothing to do with arrows', () => {
    const board = board2()
    const op: BoardOp = { kind: 'reorder', entries: [{ id: 'a', index: 2 }] }
    expect(withArrowsFollowing(board, op)).toBe(op)
  })
})
