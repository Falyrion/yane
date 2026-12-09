import { describe, expect, it, vi } from 'vitest'
import { Board } from './board'
import { encodePoints } from './points'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import type { Scene } from './scene'

function rect(id: string, x = 0, y = 0, w = 10, h = 10): BoardItem {
  return { id, type: 'rect', x, y, w, h, strokeWidth: 0 }
}

function boardOf(...items: BoardItem[]) {
  return new Board({ version: 1, settings: {}, items } as Scene)
}

const order = (board: Board) => board.scene.items.map((item) => item.id)
const WORLD = { x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }
const visibleOrder = (board: Board) => board.itemsIn(WORLD).map((item) => item.id)

describe('Board on open', () => {
  it('finds items in z-order', () => {
    const board = boardOf(rect('bottom'), rect('middle'), rect('top'))
    expect(visibleOrder(board)).toEqual(['bottom', 'middle', 'top'])
    expect(board.liveCount).toBe(3)
  })

  it('leaves alone what it cannot work with, keeping it in place', () => {
    const unknown = { id: 'u', type: 'kind-from-the-future', x: 0, y: 0, w: 1, h: 1 } as BoardItem
    const damaged = { id: 'd', type: 'rect', x: 'oops', y: 0, w: 1, h: 1 } as unknown as BoardItem
    const noId = { type: 'rect', x: 0, y: 0, w: 1, h: 1 } as unknown as BoardItem
    const repeat = rect('a', 500, 500)
    const notAnObject = null as unknown as BoardItem
    const board = boardOf(rect('a'), unknown, damaged, noId, repeat, notAnObject, rect('b'))

    expect(visibleOrder(board)).toEqual(['a', 'b'])
    expect(board.get('u')).toBeUndefined()
    expect(board.get('a')!.x).toBe(0)

    // Edits around them don't move or drop them, or let them take over an id.
    board.apply({ kind: 'remove', ids: ['a'] })
    expect(board.scene.items).toEqual([unknown, damaged, noId, repeat, notAnObject, rect('b')])
    expect(board.get('a')).toBeUndefined()
    board.undo()
    expect(board.scene.items[0].id).toBe('a')
    expect(board.get('a')!.x).toBe(0)
    expect(board.get('b')).toBe(board.scene.items[6])
  })
})

describe('applying edits', () => {
  it('adds at given positions', () => {
    const board = boardOf(rect('a'), rect('b'))
    board.apply({ kind: 'add', entries: [{ index: 0, item: rect('x') }, { index: 2, item: rect('y') }, { index: 4, item: rect('z') }] })
    expect(order(board)).toEqual(['x', 'a', 'y', 'b', 'z'])
    expect(visibleOrder(board)).toEqual(['x', 'a', 'y', 'b', 'z'])
  })

  it('refuses a bad item and leaves the board as it was', () => {
    const board = boardOf(rect('a'))
    const bad = { id: 'bad', type: 'rect', x: NaN, y: 0, w: 1, h: 1 } as BoardItem
    expect(() => board.apply({ kind: 'add', entries: [{ index: 1, item: rect('ok') }, { index: 2, item: bad }] })).toThrow()
    expect(() => board.apply({ kind: 'add', entries: [{ index: 1, item: rect('a') }] })).toThrow()
    expect(() => board.apply({ kind: 'replace', items: [bad, { ...rect('a'), id: 'a', x: Infinity }] })).toThrow()
    expect(order(board)).toEqual(['a'])
    expect(board.canUndo).toBe(false)
  })

  it('removes, keeping the order of the rest', () => {
    const board = boardOf(rect('a'), rect('b'), rect('c'), rect('d'))
    board.apply({ kind: 'remove', ids: ['c', 'a', 'missing'] })
    expect(order(board)).toEqual(['b', 'd'])
    expect(board.get('a')).toBeUndefined()
    expect(visibleOrder(board)).toEqual(['b', 'd'])
  })

  it('replaces an item and moves it in the index', () => {
    const board = boardOf(rect('a'), rect('b'))
    board.apply({ kind: 'replace', items: [rect('a', 5000, 5000)] })
    expect(board.itemsIn({ x0: 4999, y0: 4999, x1: 5001, y1: 5001 }).map((item) => item.id)).toEqual(['a'])
    expect(board.itemsIn({ x0: 0, y0: 0, x1: 1, y1: 1 }).map((item) => item.id)).toEqual(['b'])
    expect(order(board)).toEqual(['a', 'b'])
  })

  it('reorders, keeping everything else in order', () => {
    const board = boardOf(rect('a'), rect('b'), rect('c'), rect('d'))
    board.apply({ kind: 'reorder', entries: [{ id: 'a', index: 3 }] })
    expect(visibleOrder(board)).toEqual(['b', 'c', 'd', 'a'])
    board.apply({ kind: 'reorder', entries: [{ id: 'c', index: 0 }, { id: 'a', index: 1 }] })
    expect(visibleOrder(board)).toEqual(['c', 'a', 'b', 'd'])
  })

  it('does nothing and records nothing for an edit that changes nothing', () => {
    const board = boardOf(rect('a'))
    const listener = vi.fn()
    board.subscribe(listener)
    board.apply({ kind: 'remove', ids: ['missing'] })
    board.apply({ kind: 'replace', items: [rect('missing')] })
    board.apply({ kind: 'reorder', entries: [{ id: 'missing', index: 0 }] })
    expect(listener).not.toHaveBeenCalled()
    expect(board.canUndo).toBe(false)
  })

  it('reports the areas that changed, before and after a move', () => {
    const board = boardOf(rect('a'))
    const listener = vi.fn()
    const stop = board.subscribe(listener)
    board.apply({ kind: 'replace', items: [rect('a', 100, 100)] })
    expect(listener).toHaveBeenCalledWith([{ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 100, y0: 100, x1: 110, y1: 110 }])
    stop()
    board.undo()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('undo and redo', () => {
  // Every kind of edit, each checked for a full trip back and forth.
  const EDITS: [string, (board: Board) => void][] = [
    ['add in the middle', (b) => b.apply({ kind: 'add', entries: [{ index: 1, item: rect('new') }] })],
    ['add at the end', (b) => b.apply({ kind: 'add', entries: [{ index: 4, item: rect('new') }] })],
    ['remove several', (b) => b.apply({ kind: 'remove', ids: ['d', 'b'] })],
    ['replace', (b) => b.apply({ kind: 'replace', items: [rect('b', 900, 900), rect('c', -900, 0)] })],
    ['reorder to the top', (b) => b.apply({ kind: 'reorder', entries: [{ id: 'a', index: 3 }] })],
    ['reorder to the bottom', (b) => b.apply({ kind: 'reorder', entries: [{ id: 'c', index: 0 }, { id: 'd', index: 1 }] })],
    ['batch', (b) => b.apply({ kind: 'batch', ops: [
      { kind: 'remove', ids: ['a'] },
      { kind: 'add', entries: [{ index: 0, item: rect('a2') }] },
      { kind: 'replace', items: [rect('a2', 50, 50)] },
      { kind: 'reorder', entries: [{ id: 'a2', index: 3 }] },
    ] })],
  ]

  it.each(EDITS)('%s', (_name, edit) => {
    const board = boardOf(rect('a'), rect('b'), rect('c'), rect('d'))
    const start = [...board.scene.items]

    edit(board)
    const after = [...board.scene.items]
    const afterVisible = visibleOrder(board)
    expect(after).not.toEqual(start)

    board.undo()
    expect(board.scene.items).toEqual(start)
    expect(visibleOrder(board)).toEqual(['a', 'b', 'c', 'd'])
    expect(board.canUndo).toBe(false)
    expect(board.canRedo).toBe(true)

    board.redo()
    expect(board.scene.items).toEqual(after)
    expect(visibleOrder(board)).toEqual(afterVisible)
    expect(board.canRedo).toBe(false)

    board.undo()
    expect(board.scene.items).toEqual(start)
  })

  it('restores the same item objects, so caches stay valid', () => {
    const original = rect('a')
    const board = boardOf(original)
    board.apply({ kind: 'replace', items: [rect('a', 5, 5)] })
    board.undo()
    expect(board.get('a')).toBe(original)
  })

  it('walks back through several edits', () => {
    const board = boardOf(rect('a'))
    board.apply({ kind: 'add', entries: [{ index: 1, item: rect('b') }] })
    board.apply({ kind: 'remove', ids: ['a'] })
    board.apply({ kind: 'replace', items: [rect('b', 7, 7)] })
    board.undo()
    expect(board.get('b')!.x).toBe(0)
    board.undo()
    expect(order(board)).toEqual(['a', 'b'])
    board.undo()
    expect(order(board)).toEqual(['a'])
    board.undo() // nothing left
    expect(order(board)).toEqual(['a'])
  })

  it('forgets redo once a new edit is made', () => {
    const board = boardOf(rect('a'))
    board.apply({ kind: 'remove', ids: ['a'] })
    board.undo()
    board.apply({ kind: 'add', entries: [{ index: 1, item: rect('b') }] })
    expect(board.canRedo).toBe(false)
    board.redo()
    expect(order(board)).toEqual(['a', 'b'])
  })

  it('tells listeners on undo and redo too, which is what marks the board dirty', () => {
    const board = boardOf(rect('a'))
    const listener = vi.fn()
    board.subscribe(listener)
    board.apply({ kind: 'remove', ids: ['a'] })
    board.undo()
    board.redo()
    expect(listener).toHaveBeenCalledTimes(3)
  })
})

describe('hitTest', () => {
  it('finds the top item at a point', () => {
    const board = boardOf(rect('bottom', 0, 0, 100, 100), rect('top', 50, 50, 100, 100))
    expect(board.hitTest(60, 60, 0)?.id).toBe('top')
    expect(board.hitTest(10, 10, 0)?.id).toBe('bottom')
    expect(board.hitTest(500, 500, 0)).toBeNull()
  })

  it('follows z-order after a reorder', () => {
    const board = boardOf(rect('a', 0, 0, 100, 100), rect('b', 0, 0, 100, 100))
    board.apply({ kind: 'reorder', entries: [{ id: 'a', index: 1 }] })
    expect(board.hitTest(10, 10, 0)?.id).toBe('a')
  })

  it('tells a pen stroke from the space inside its box', () => {
    const board = boardOf({
      id: 'stroke', type: 'pen', x: 0, y: 0, w: 100, h: 0, strokeWidth: 2,
      pts: encodePoints([0, 0, 100, 0]),
    })
    expect(board.hitTest(50, 0.5, 0)?.id).toBe('stroke')
    expect(board.hitTest(50, 30, 1)).toBeNull()
    expect(board.hitTest(50, 4, 5)?.id).toBe('stroke')
  })

  it('takes rotation into account', () => {
    const turned = { ...rect('a', 0, 40, 100, 20), rotation: 90 }
    const board = boardOf(turned)
    expect(board.hitTest(50, 95, 0)?.id).toBe('a')
    expect(board.hitTest(95, 50, 0)).toBeNull()
  })

  it('counts anywhere inside a closed shape', () => {
    const board = boardOf(
      { id: 'tri', type: 'triangle', x: 0, y: 0, w: 100, h: 100, strokeWidth: 0 },
      { id: 'oval', type: 'ellipse', x: 200, y: 0, w: 100, h: 100, strokeWidth: 0 },
    )
    expect(board.hitTest(50, 80, 0)?.id).toBe('tri')
    expect(board.hitTest(2, 2, 0)).toBeNull() // inside the box, outside the triangle
    expect(board.hitTest(250, 50, 0)?.id).toBe('oval')
    expect(board.hitTest(202, 2, 0)).toBeNull()
  })

  it('touches a connector only near its line', () => {
    const board = boardOf({ id: 'line', type: 'arrow', x: 0, y: 0, w: 100, h: 100, points: [0, 0, 100, 100], strokeWidth: 2 })
    expect(board.hitTest(50, 50, 0)?.id).toBe('line')
    expect(board.hitTest(90, 10, 2)).toBeNull()
  })
})

describe('extent', () => {
  it('reports the box around the board, following edits', () => {
    const board = boardOf(rect('a'))
    expect(board.extent()).toEqual({ x0: 0, y0: 0, x1: 10, y1: 10 })
    board.apply({ kind: 'remove', ids: ['a'] })
    expect(board.extent()).toBeNull()
  })
})
