import { describe, expect, it } from 'vitest'
import { placeImages } from './placeImages'

const VIEW = { width: 1000, height: 1000, zoom: 1 }

describe('placeImages', () => {
  it('centres an image on the point, at its own size', () => {
    expect(placeImages([{ width: 200, height: 100 }], { x: 500, y: 300 }, VIEW)).toEqual([
      { x: 400, y: 250, w: 200, h: 100 },
    ])
  })

  it('shrinks one too big for the view, keeping its shape', () => {
    const [box] = placeImages([{ width: 4000, height: 2000 }], { x: 0, y: 0 }, VIEW)
    expect(box.w).toBeCloseTo(600)
    expect(box.h).toBeCloseTo(300)
  })

  it('never enlarges a small image', () => {
    expect(placeImages([{ width: 10, height: 10 }], { x: 0, y: 0 }, VIEW)[0].w).toBe(10)
  })

  it('keeps the same size on screen at any zoom', () => {
    const [box] = placeImages([{ width: 200, height: 100 }], { x: 0, y: 0 }, { ...VIEW, zoom: 0.5 })
    expect(box.w).toBe(400)
    expect(box.h).toBe(200)
  })

  it('lays several out in a row, centred together', () => {
    const boxes = placeImages([{ width: 100, height: 100 }, { width: 100, height: 50 }], { x: 0, y: 0 }, VIEW)
    expect(boxes[0]).toEqual({ x: -108, y: -50, w: 100, h: 100 })
    expect(boxes[1]).toEqual({ x: 8, y: -25, w: 100, h: 50 })
  })
})
