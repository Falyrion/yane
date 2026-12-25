import { describe, expect, it, vi } from 'vitest'
import { drawItems, hitTestClick, hitTestItem, isClickThrough, isInMarquee, isLinkable } from './registry'
import { makePen } from './pen'
import { makeBoxShape } from './shapes'
import { DrawContext } from './types'
import type { BoardItem, CanvasContext } from './types'

const STYLE = { stroke: '#fff', strokeWidth: 2, lineStyle: 'solid' as const }

describe('rounded rectangle', () => {
  // 100 by 100, so its corners have a radius of 15 and it reaches 1 past its outline.
  const shape = makeBoxShape('a', 'roundedRect', 0, 0, 100, 100, STYLE)
  const hits = (x: number, y: number) => hitTestItem(shape, x, y, 0)

  it('counts a press anywhere inside it and up to its outline', () => {
    expect(hits(50, 50)).toBe(true)
    expect(hits(-1, 50)).toBe(true)
    expect(hits(50, 101)).toBe(true)
    expect(hits(-1.5, 50)).toBe(false)
  })

  it('does not count the part of the box its corners cut off', () => {
    expect(hits(1, 1)).toBe(false)
    expect(hits(99, 99)).toBe(false)
    expect(hits(5, 5)).toBe(true) // just inside the arc
  })

  it('turns with the item', () => {
    const turned = { ...shape, rotation: 45 }
    expect(hitTestItem(turned, 50, -15, 0)).toBe(true) // a corner of the box, turned to the top
    expect(hitTestItem(turned, 1, 1, 0)).toBe(false)
  })

  it('takes arrows', () => {
    expect(isLinkable(shape)).toBe(true)
  })
})

describe('a click on a shape', () => {
  // On the outline of each kind, in a box of 200 by 100.
  const ON_OUTLINE: Record<string, [number, number]> = {
    rect: [0, 50],
    roundedRect: [16 - 16 * Math.SQRT1_2, 16 - 16 * Math.SQRT1_2], // on a corner's arc
    ellipse: [100 + 100 * Math.SQRT1_2, 50 + 50 * Math.SQRT1_2],
    triangle: [50, 50],
    diamond: [50, 25],
    hexagon: [25, 25],
    star: [100, 0],
  }

  it.each(Object.entries(ON_OUTLINE))('counts on the outline of a %s, and not inside it', (type, [x, y]) => {
    const shape = makeBoxShape('a', type, 0, 0, 200, 100, STYLE)
    expect(hitTestClick(shape, x, y, 0)).toBe(true)
    expect(hitTestClick(shape, 100, 50, 6)).toBe(false)
    expect(hitTestItem(shape, 100, 50, 6)).toBe(true)
    expect(hitTestClick(shape, -20, -20, 6)).toBe(false)
  })

  it('counts as far inside the outline as outside it', () => {
    for (const type of ['rect', 'roundedRect', 'ellipse', 'diamond']) {
      const shape = makeBoxShape('a', type, 0, 0, 100, 100, STYLE)
      expect(hitTestClick(shape, -4, 50, 6)).toBe(true)
      expect(hitTestClick(shape, 4, 50, 6)).toBe(true)
      expect(hitTestClick(shape, 12, 50, 6)).toBe(false)
    }
  })

  it('counts anywhere on a shape too small to have room inside', () => {
    for (const type of ['rect', 'roundedRect', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star']) {
      expect(hitTestClick(makeBoxShape('a', type, 0, 0, 10, 10, STYLE), 5, 5, 6)).toBe(true)
    }
  })

  it('turns with the shape', () => {
    const turned = { ...makeBoxShape('a', 'rect', 0, 0, 200, 100, STYLE), rotation: 90 }
    expect(hitTestClick(turned, 50, 50, 6)).toBe(true) // the long side, now upright
    expect(hitTestClick(turned, 100, 100, 6)).toBe(false)
  })
})

describe('a marquee on a shape', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 })
  const TYPES = ['rect', 'roundedRect', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star']

  it.each(TYPES)('selects a %s by its outline, and not from inside it', (type) => {
    const shape = makeBoxShape('a', type, 0, 0, 200, 200, STYLE)
    expect(isInMarquee(shape, box(90, 90, 110, 110))).toBe(false)
    expect(isInMarquee(shape, box(90, 90, 110, 300))).toBe(true) // out through the bottom
    expect(isInMarquee(shape, box(-10, -10, 210, 210))).toBe(true)
    expect(isInMarquee(shape, box(300, 0, 400, 200))).toBe(false)
  })

  it('does not count the corners of the box that the outline leaves empty', () => {
    for (const type of ['ellipse', 'triangle', 'diamond', 'hexagon', 'star']) {
      expect(isInMarquee(makeBoxShape('a', type, 0, 0, 200, 200, STYLE), box(-10, -10, 15, 15))).toBe(false)
    }
  })

  it('counts the full width of the outline', () => {
    const thick = makeBoxShape('a', 'rect', 0, 0, 200, 200, { ...STYLE, strokeWidth: 20 })
    expect(isInMarquee(thick, box(9, 50, 100, 100))).toBe(true)
    expect(isInMarquee(thick, box(11, 50, 100, 100))).toBe(false)
  })

  it('turns with the shape', () => {
    const turned = { ...makeBoxShape('a', 'rect', 0, 0, 200, 100, STYLE), rotation: 90 }
    expect(isInMarquee(turned, box(60, -40, 140, 140))).toBe(false)
    expect(isInMarquee(turned, box(40, 40, 100, 60))).toBe(true)
    expect(isInMarquee(turned, box(0, 40, 40, 60))).toBe(false)
  })

  it('selects anything else from anywhere on it', () => {
    expect(isInMarquee({ id: 'i', type: 'image', x: 0, y: 0, w: 200, h: 200 }, box(90, 90, 110, 110))).toBe(true)
  })
})

describe('a highlighter stroke', () => {
  const STROKE = { stroke: '#ff0', strokeWidth: 24 }

  function draw(items: BoardItem[], zoom: number) {
    const alphas: number[] = []
    const ctx = {
      globalAlpha: 1,
      stroke() {
        alphas.push(ctx.globalAlpha)
      },
      fillRect() {
        alphas.push(ctx.globalAlpha)
      },
      setLineDash() {},
    }
    vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} quadraticCurveTo() {} })
    drawItems(new DrawContext(ctx as unknown as CanvasContext, zoom), items)
    vi.unstubAllGlobals()
    return { alphas, end: ctx.globalAlpha }
  }

  it('is see-through, and leaves what comes after it solid', () => {
    const items = [makePen('h', [0, 0, 100, 0], STROKE, 'highlighter'), makePen('p', [0, 0, 100, 0], STYLE)]
    expect(draw(items, 1)).toEqual({ alphas: [0.4, 1], end: 1 })
  })

  it('is see-through even as a dot, far zoomed out', () => {
    expect(draw([makePen('h', [0, 0, 100, 0], STROKE, 'highlighter')], 0.01)).toEqual({ alphas: [0.4], end: 1 })
  })

  it('lets a click through, unlike a pen', () => {
    expect(isClickThrough(makePen('h', [0, 0, 100, 0], STROKE, 'highlighter'))).toBe(true)
    expect(isClickThrough(makePen('p', [0, 0, 100, 0], STYLE))).toBe(false)
  })

  it('is hit across its full width', () => {
    const item = makePen('h', [0, 0, 100, 0], STROKE, 'highlighter')
    expect(hitTestItem(item, 50, 11, 0)).toBe(true)
    expect(hitTestItem(item, 50, 13, 0)).toBe(false)
  })
})
