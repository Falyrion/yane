import { describe, expect, it } from 'vitest'
import { DrawContext } from './types'
import type { CanvasContext } from './types'

// The dash pattern a line of this width gets at this zoom, in world units.
function dashOf(width: number, zoom: number, lineStyle: string): number[] {
  let dash: number[] = []
  const ctx = { setLineDash: (next: number[]) => { dash = next } }
  new DrawContext(ctx as unknown as CanvasContext, zoom).stroke('#fff', width, lineStyle)
  return dash
}

describe('a line on a canvas that drew before', () => {
  it('is solid, even if the last drawing ended on a dashed line', () => {
    let dash: number[] = []
    const ctx = { setLineDash: (next: number[]) => { dash = next } } as unknown as CanvasContext
    new DrawContext(ctx, 1).stroke('#fff', 1, 'dashed')
    expect(dash).toEqual([3, 3])
    new DrawContext(ctx, 1).stroke('#fff', 1, 'solid')
    expect(dash).toEqual([])
  })
})

describe('dotted lines', () => {
  it('are round dots from their caps while wider than a device pixel', () => {
    expect(dashOf(3, 1, 'dotted')).toEqual([0.01, 6])
    expect(dashOf(1, 2, 'dotted')).toEqual([0.01, 2])
  })

  // These are what the browser would otherwise leave out.
  it.each([
    ['a thin line at 100%', 1, 1],
    ['a thin line zoomed out', 1, 0.1],
    ['a thick line zoomed out until it is one pixel', 5, 0.2],
    ['a line narrower than a pixel', 3, 0.1],
    ['a zoom a rounding error too high', 1, 1 + 1e-9],
  ])('are real one-pixel dashes for %s', (_name, width, zoom) => {
    const pixel = 1 / zoom
    expect(dashOf(width, zoom, 'dotted')).toEqual([pixel, pixel * 2])
  })

  it('leaves the other line styles alone', () => {
    expect(dashOf(1, 1, 'dashed')).toEqual([3, 3])
    expect(dashOf(1, 1, 'solid')).toEqual([])
  })
})
