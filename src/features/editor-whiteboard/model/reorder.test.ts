import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { bringForward, bringToFront, sendBackward, sendToBack } from './reorder'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import type { Scene } from './scene'

function rect(id: string, x = 0): BoardItem {
  return { id, type: 'rect', x, y: 0, w: 10, h: 10, strokeWidth: 0 }
}

function boardOf(...items: BoardItem[]) {
  return new Board({ version: 1, settings: {}, items } as Scene)
}

const order = (board: Board) => board.scene.items.map((item) => item.id)

function run(board: Board, make: (board: Board, ids: string[]) => ReturnType<typeof bringToFront>, ids: string[]) {
  const op = make(board, ids)
  if (op) board.apply(op)
  return op
}

describe('bringToFront and sendToBack', () => {
  it('move a group to the end, keeping its order', () => {
    const board = boardOf(rect('a'), rect('b'), rect('c'), rect('d'))
    run(board, bringToFront, ['c', 'a'])
    expect(order(board)).toEqual(['b', 'd', 'a', 'c'])
    run(board, sendToBack, ['c', 'a'])
    expect(order(board)).toEqual(['a', 'c', 'b', 'd'])
  })

  it('do nothing for what is already there', () => {
    const board = boardOf(rect('a'), rect('b'), rect('c'))
    expect(bringToFront(board, ['b', 'c'])).toBeNull()
    expect(sendToBack(board, ['a', 'b'])).toBeNull()
    expect(bringToFront(board, ['missing'])).toBeNull()
    expect(bringToFront(board, [])).toBeNull()
  })

  it('undo to the exact order', () => {
    const board = boardOf(rect('a'), rect('b'), rect('c'), rect('d'))
    run(board, bringToFront, ['a', 'c'])
    board.undo()
    expect(order(board)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('bringForward and sendBackward', () => {
  it('step past the next overlapping item, not the next in the list', () => {
    const board = boardOf(rect('a'), rect('far', 5000), rect('over'), rect('also-far', 9000))
    run(board, bringForward, ['a'])
    expect(order(board)).toEqual(['far', 'over', 'a', 'also-far'])
    run(board, sendBackward, ['a'])
    expect(order(board)).toEqual(['far', 'a', 'over', 'also-far'])
  })

  it('stop when nothing overlaps in that direction', () => {
    const board = boardOf(rect('far', 5000), rect('a'), rect('far2', 9000))
    expect(bringForward(board, ['a'])).toBeNull()
    expect(sendBackward(board, ['a'])).toBeNull()
  })

  it('move a group together, closing it up', () => {
    const board = boardOf(rect('a'), rect('x'), rect('b'), rect('y'), rect('z'))
    run(board, bringForward, ['a', 'b'])
    expect(order(board)).toEqual(['x', 'y', 'a', 'b', 'z'])
    run(board, sendBackward, ['a', 'b'])
    expect(order(board)).toEqual(['x', 'a', 'b', 'y', 'z'])
  })

  it('undo to the exact order', () => {
    const board = boardOf(rect('a'), rect('x'), rect('b'), rect('y'))
    run(board, bringForward, ['a', 'b'])
    board.undo()
    expect(order(board)).toEqual(['a', 'x', 'b', 'y'])
  })
})
