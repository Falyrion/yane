import { describe, expect, it, vi } from 'vitest'
import { collectMediaRefs, drawItems, hitTestItem, isClickThrough, isLinkable } from './registry'
import { makeImage } from './image'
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

describe('collectMediaRefs', () => {
  it('finds each image once, however often it is used', () => {
    const refs = collectMediaRefs([
      makeImage('a', 'one.jpg', 0, 0, 10, 10),
      makeImage('b', 'one.jpg', 50, 0, 10, 10),
      makeImage('c', 'two.webp', 90, 0, 10, 10),
    ])
    expect([...refs].sort()).toEqual(['one.jpg', 'two.webp'])
  })

  it('counts an image too damaged to place on the board', () => {
    expect([...collectMediaRefs([{ id: 'i', type: 'image', x: 'oops', src: 'kept.jpg' }])]).toEqual(['kept.jpg'])
  })

  it('ignores what known kinds of item say in other fields', () => {
    const pen = makePen('p', [0, 0, 10, 10], STYLE)
    const label = { id: 't', type: 'text', x: 0, y: 0, w: 1, h: 1, text: 'not-a-file.jpg' }
    expect(collectMediaRefs([pen, label]).size).toBe(0)
  })

  it('keeps every string on a kind this build does not know, at any depth', () => {
    const refs = collectMediaRefs([{ type: 'video', poster: 'poster.jpg', sources: [{ file: 'clip.mp4' }] }])
    expect(refs.has('poster.jpg')).toBe(true)
    expect(refs.has('clip.mp4')).toBe(true)
  })

  it('survives items that are not items', () => {
    expect(collectMediaRefs([null, 3, 'stray', []]).size).toBe(0)
  })
})
