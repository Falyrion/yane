import { describe, expect, it } from 'vitest'
import { SpatialIndex } from './spatialIndex'

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })

describe('SpatialIndex', () => {
  it('finds what meets a rectangle and nothing else', () => {
    const index = new SpatialIndex()
    index.set('a', box(0, 0, 10, 10))
    index.set('b', box(100, 100, 110, 110))
    index.set('c', box(5000, 5000, 5010, 5010))
    expect(index.query(box(-5, -5, 105, 105)).sort()).toEqual(['a', 'b'])
    expect(index.query(box(4000, 4000, 4100, 4100))).toEqual([])
  })

  it('returns an item spanning several cells once', () => {
    const index = new SpatialIndex()
    index.set('wide', box(0, 0, 9000, 10))
    expect(index.query(box(0, 0, 9000, 10))).toEqual(['wide'])
  })

  it('counts touching edges as meeting', () => {
    const index = new SpatialIndex()
    index.set('a', box(0, 0, 10, 10))
    expect(index.query(box(10, 10, 20, 20))).toEqual(['a'])
  })

  it('handles negative coordinates', () => {
    const index = new SpatialIndex()
    index.set('a', box(-5000, -5000, -4990, -4990))
    expect(index.query(box(-5001, -5001, -4999, -4999))).toEqual(['a'])
    expect(index.query(box(0, 0, 10, 10))).toEqual([])
  })

  it('moves an item when it is set again', () => {
    const index = new SpatialIndex()
    index.set('a', box(0, 0, 10, 10))
    index.set('a', box(9000, 9000, 9010, 9010))
    expect(index.size).toBe(1)
    expect(index.query(box(0, 0, 20, 20))).toEqual([])
    expect(index.query(box(9000, 9000, 9010, 9010))).toEqual(['a'])
  })

  it('forgets a deleted item, leaving others in the same cell', () => {
    const index = new SpatialIndex()
    index.set('a', box(0, 0, 10, 10))
    index.set('b', box(1, 1, 11, 11))
    index.delete('a')
    index.delete('missing')
    expect(index.query(box(0, 0, 20, 20))).toEqual(['b'])
    expect(index.size).toBe(1)
  })

  it('finds an item far too big for the grid from anywhere under it', () => {
    const index = new SpatialIndex()
    index.set('huge', box(-1e6, -1e6, 1e6, 1e6))
    expect(index.query(box(5, 5, 6, 6))).toEqual(['huge'])
    expect(index.query(box(2e6, 2e6, 2e6 + 1, 2e6 + 1))).toEqual([])
    index.delete('huge')
    expect(index.query(box(5, 5, 6, 6))).toEqual([])
  })

  it('answers a huge rectangle over a sparse board', () => {
    const index = new SpatialIndex()
    index.set('a', box(0, 0, 10, 10))
    index.set('b', box(1e7, 1e7, 1e7 + 10, 1e7 + 10))
    expect(index.query(box(-1e8, -1e8, 1e8, 1e8)).sort()).toEqual(['a', 'b'])
    expect(index.query(box(-1e8, -1e8, -1e7, -1e7))).toEqual([])
  })

  it('reports the box around everything', () => {
    const index = new SpatialIndex()
    expect(index.extent()).toBeNull()
    index.set('a', box(0, -5, 10, 10))
    index.set('b', box(-20, 3, 4, 40))
    expect(index.extent()).toEqual(box(-20, -5, 10, 40))
  })
})
