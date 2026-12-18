import { describe, expect, it } from 'vitest'
import { GRID_CELL, nearestLine, snappedDrawSpan, snappedMove, snappedResize } from './grid'

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })

describe('nearestLine', () => {
  it('rounds to the closest grid line, either way', () => {
    expect(nearestLine(0)).toBe(0)
    expect(nearestLine(11)).toBe(0)
    expect(nearestLine(13)).toBe(GRID_CELL)
    expect(nearestLine(-13)).toBe(-GRID_CELL)
  })
})

describe('snappedDrawSpan', () => {
  it('puts both ends of a drag on the nearest grid lines, either way', () => {
    expect(snappedDrawSpan(5, 100)).toEqual([0, 96])
    expect(snappedDrawSpan(100, 5)).toEqual([96, 0])
  })

  it('keeps the ends a cell apart, on the side the pointer is', () => {
    expect(snappedDrawSpan(30, 32)).toEqual([24, 48])
    expect(snappedDrawSpan(30, 20)).toEqual([24, 0])
  })
})

describe('snappedMove', () => {
  it('puts the top-left corner on the grid nearest where it was dragged', () => {
    const start = box(5, 7, 105, 57)
    const { dx, dy } = snappedMove(start, 30, -20)
    expect(start.x0 + dx).toBe(24)
    expect(start.y0 + dy).toBe(-24)
  })

  it('pulls a box that started off the grid onto it, even without moving', () => {
    expect(snappedMove(box(5, 30, 10, 40), 0, 0)).toEqual({ dx: -5, dy: -6 })
  })
})

describe('snappedResize', () => {
  it('snaps the edges a corner drag moved, and leaves the others', () => {
    const from = box(5, 5, 100, 100)
    expect(snappedResize(from, box(5, 5, 130, 160), false)).toEqual(box(5, 5, 120, 168))
  })

  it('snaps only the edge a side drag moved', () => {
    const from = box(0, 0, 96, 48)
    expect(snappedResize(from, box(0, 0, 110, 48), false)).toEqual(box(0, 0, 120, 48))
    expect(snappedResize(from, box(-30, 0, 96, 48), false)).toEqual(box(-24, 0, 96, 48))
  })

  it('never makes a box less than a cell across', () => {
    const from = box(0, 0, 96, 96)
    expect(snappedResize(from, box(0, 0, 3, 96), false)).toEqual(box(0, 0, GRID_CELL, 96))
    expect(snappedResize(from, box(90, 0, 96, 96), false)).toEqual(box(96 - GRID_CELL, 0, 96, 96))
  })

  it('snaps both edges when both moved, as in a resize about the middle', () => {
    expect(snappedResize(box(0, 0, 96, 96), box(-10, 0, 106, 96), false)).toEqual(box(0, 0, 96, 96))
    expect(snappedResize(box(0, 0, 96, 96), box(-20, 0, 116, 96), false)).toEqual(box(-24, 0, 120, 96))
  })

  it('keeps an image in proportion, with its sides on the grid', () => {
    // 2:1, dragged by its bottom-right corner
    const from = box(0, 0, 96, 48)
    const to = box(0, 0, 130, 65)
    expect(snappedResize(from, to, true)).toEqual(box(0, 0, 120, 60))
  })

  it('keeps the bottom of an image put when dragged by a top corner', () => {
    const from = box(0, 0, 96, 48)
    const to = box(-34, -17, 96, 48)
    expect(snappedResize(from, to, true)).toEqual(box(-24, -12, 96, 48))
  })

  it('leaves a box that did not change as it is', () => {
    const same = box(1, 2, 33, 44)
    expect(snappedResize(same, same, false)).toEqual(same)
  })
})
