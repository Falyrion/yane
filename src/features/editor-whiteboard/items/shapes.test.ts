import { describe, expect, it, vi } from 'vitest'
import { drawItems, moveItem, reflowsOnResize, resizeLimitsOf, restyleItem, transformItem } from './registry'
import { holdsShapeText, makeBoxShape, paintShapePlaceholder, SHAPE_FONT_SIZE, shapeText, shapeTextArea, shapeTextColor, shapeTextLines, withShapeText } from './shapes'
import { DrawContext } from './types'
import type { BoardItem, CanvasContext } from './types'

const shape = (type = 'rect', w = 200, h = 100, fill: string | null = null) =>
  makeBoxShape('s', type, 0, 0, w, h, { stroke: '#fff', strokeWidth: 2, lineStyle: 'solid', ...(fill ? { fill } : {}) })

const LONG = Array.from({ length: 40 }, () => 'word').join(' ')

const resized = (item: BoardItem, w: number, h = item.h) =>
  transformItem(item, { a: w / item.w, b: 0, c: 0, d: h / item.h, e: item.x - (item.x * w) / item.w, f: item.y - (item.y * h) / item.h })

describe('text in a shape', () => {
  it('can go in every kind of shape, and nothing else', () => {
    for (const type of ['rect', 'roundedRect', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star']) expect(holdsShapeText(type)).toBe(true)
    for (const type of ['text', 'stickyNote', 'image', 'line', 'pen']) expect(holdsShapeText(type)).toBe(false)
  })

  it('goes in the part of the box inside the outline, less its padding', () => {
    expect(shapeTextArea(shape('rect'))).toEqual({ x0: 10, y0: 10, x1: 190, y1: 90 })
    expect(shapeTextArea(shape('triangle', 200, 200))).toEqual({ x0: 54, y0: 104, x1: 146, y1: 196 })
  })

  it('leaves the shape as it was while it fits', () => {
    const out = withShapeText(shape(), 'hello')
    expect(out).toMatchObject({ text: 'hello', h: 100, minH: 100 })
    expect(shapeTextLines(out)).toEqual(['hello'])
  })

  it('makes the shape taller when it needs the room, keeping its top', () => {
    const out = withShapeText(shape(), LONG)
    expect(out.h).toBeGreaterThan(100)
    expect(out).toMatchObject({ x: 0, y: 0, w: 200, minH: 100 })
    const area = shapeTextArea(out)
    expect(area.y1 - area.y0).toBeGreaterThanOrEqual(shapeTextLines(out).length * SHAPE_FONT_SIZE * 1.3 - 0.1)
  })

  it('goes back to its own height once the text is shorter again', () => {
    expect(withShapeText(withShapeText(shape(), LONG), 'short').h).toBe(100)
  })

  it('leaves nothing behind when emptied', () => {
    const out = withShapeText(withShapeText(shape(), LONG), '')
    expect(out.h).toBe(100)
    expect('text' in out).toBe(false)
    expect('minH' in out).toBe(false)
    expect(shapeText(out)).toBe('')
  })

  it('changes nothing about resizing a shape without text', () => {
    const item = shape()
    expect(reflowsOnResize(item)).toBe(false)
    expect(resizeLimitsOf(item, 50)).toBeNull()
    expect(resized(item, 50, 20)).toMatchObject({ w: 50, h: 20 })
  })

  it('wraps again when resized, rather than stretching', () => {
    const item = withShapeText(shape(), 'one two three four five six')
    expect(reflowsOnResize(item)).toBe(true)
    const narrow = resized(item, 80)
    expect(shapeTextLines(narrow).length).toBeGreaterThan(shapeTextLines(item).length)
  })

  it('cannot be made shorter than its text, and goes back when dragged out again', () => {
    const item = withShapeText(shape(), LONG)
    const squashed = resized(item, item.w, 20)
    expect(squashed.h).toBe(item.h)
    expect(resized(squashed, item.w, item.h).h).toBe(item.h)
    expect(resizeLimitsOf(item, item.w)?.minH).toBe(item.h)
  })

  it('takes up more room at a larger size', () => {
    const item = withShapeText(shape(), LONG)
    expect(restyleItem({ ...item, fontSize: 32 }).h).toBeGreaterThan(item.h)
  })

  it('moves with the shape', () => {
    const moved = moveItem(withShapeText(shape(), 'hello'), 30, 40)
    expect(moved).toMatchObject({ x: 30, y: 40, text: 'hello' })
    expect(shapeTextArea(moved).x0).toBe(40)
  })

  describe('colour', () => {
    it('reads on the fill unless it has its own', () => {
      expect(shapeTextColor(shape('rect', 200, 100, '#ffffff'), '#eee')).toBe('#1d1d1f')
      expect(shapeTextColor(shape('rect', 200, 100, '#f2d675'), '#eee')).toBe('#1d1d1f')
      expect(shapeTextColor(shape('rect', 200, 100, '#1e1e1e'), '#eee')).toBe('#ffffff')
      expect(shapeTextColor(shape('rect', 200, 100, '#2f6fde'), '#eee')).toBe('#ffffff')
      expect(shapeTextColor({ ...shape('rect', 200, 100, '#1e1e1e'), textColor: '#ff0000' }, '#eee')).toBe('#ff0000')
    })

    it('takes the theme text colour on a shape without fill', () => {
      expect(shapeTextColor(shape(), '#eee')).toBe('#eee')
    })
  })

  describe('placeholder', () => {
    function paint(item: BoardItem, label = 'Add text') {
      const calls: string[] = []
      const ctx = {
        globalAlpha: 1,
        textAlign: 'start',
        getTransform: () => 'base',
        setTransform: (m: string) => calls.push(`reset ${m}`),
        translate: vi.fn(),
        rotate: (angle: number) => calls.push(`rotate ${angle.toFixed(2)}`),
        fillText: (text: string) => calls.push(`text ${text} at ${ctx.globalAlpha}`),
      }
      paintShapePlaceholder(new DrawContext(ctx as unknown as CanvasContext, 1), item, label)
      return { calls, ctx }
    }

    it('is drawn faintly in a shape without text, and leaves the context as it was', () => {
      const { calls, ctx } = paint(shape())
      expect(calls).toEqual(['text Add text at 0.5', 'reset base'])
      expect(ctx.globalAlpha).toBe(1)
    })

    it('turns with the shape', () => {
      expect(paint({ ...shape(), rotation: 90 }).calls[0]).toBe('rotate 1.57')
    })

    it('is not drawn in a shape with text, or in anything else', () => {
      expect(paint(withShapeText(shape(), 'hi')).calls).toEqual([])
      expect(paint({ ...shape(), type: 'image' }).calls).toEqual([])
      expect(paint(shape(), '').calls).toEqual([])
    })
  })

  it('is drawn centred, after the shape', () => {
    const calls: string[] = []
    const ctx = {
      beginPath: vi.fn(),
      rect: vi.fn(),
      setLineDash: vi.fn(),
      fill: () => calls.push('fill'),
      stroke: () => calls.push('stroke'),
      fillText: (_text: string, x: number) => calls.push(`text ${x}`),
      textAlign: 'start',
    }
    drawItems(new DrawContext(ctx as unknown as CanvasContext, 1), [withShapeText(shape('rect', 200, 100, '#ffffff'), 'hello')])
    expect(calls).toEqual(['fill', 'stroke', 'text 100'])
    expect(ctx.textAlign).toBe('start') // and is left as it was
  })
})
