import { describe, expect, it, vi } from 'vitest'
import { arrowType, curveOf, doubleArrowType, lineType, makeConnector, withCurve, withEnd, withLink } from './connector'
import { DrawContext } from './types'
import type { ArrowLink } from './connector'
import type { CanvasContext, ItemType, LineStyle } from './types'

const STYLE = { stroke: '#fff', strokeWidth: 8, lineStyle: 'solid' as const }
const HEAD_REACH = 26 // an arm's length at this thickness

interface Stroke {
  points: [number, number][]
  dashed: boolean
}

// Draws a connector from (0, 0) to (x, 0), and returns everything it stroked, in order.
function draw(type: ItemType, name: string, x: number, lineStyle: LineStyle = 'solid') {
  const strokes: Stroke[] = []
  let points: [number, number][] = []
  let dashed = false
  const add = (px: number, py: number) => points.push([px, py])
  const ctx = {
    beginPath: () => {
      points = []
    },
    moveTo: add,
    lineTo: add,
    fill: vi.fn(),
    closePath: vi.fn(),
    stroke: () => strokes.push({ points, dashed }),
    setLineDash: (dash: number[]) => {
      dashed = dash.length > 0
    },
  }
  type.draw(new DrawContext(ctx as unknown as CanvasContext, 1), makeConnector('c', name, 0, 0, x, 0, { ...STYLE, lineStyle }))
  return { strokes, ctx }
}

describe('curved connector', () => {
  const CURVE = [60, 0, 140, 100]
  const curved = (name = 'arrow') => withCurve(makeConnector('c', name, 0, 0, 200, 100, STYLE), CURVE)

  // Everything the arrow's curve and head do on a context that records them.
  function drawCurved() {
    const bezier = vi.fn()
    const arm = vi.fn()
    const ctx = {
      beginPath: vi.fn(),
      moveTo: arm,
      lineTo: arm,
      bezierCurveTo: bezier,
      stroke: vi.fn(),
      setLineDash: vi.fn(),
    }
    arrowType.draw(new DrawContext(ctx as unknown as CanvasContext, 1), curved())
    return { bezier, arm }
  }

  it('is drawn along its control points', () => {
    expect(drawCurved().bezier).toHaveBeenCalledWith(60, 0, 140, 100, 200, 100)
  })

  it('has its head come in along the curve, and not along the line between its ends', () => {
    const { arm } = drawCurved()
    const armEnds = arm.mock.calls.filter(([x]) => x !== 0 && x !== 200)
    expect(armEnds).toHaveLength(2)
    const [[ax, ay], [bx, by]] = armEnds
    // Straight down the curve's way in, from (140, 100), the arms are level either side.
    expect(ax).toBeCloseTo(bx)
    expect(ay + by).toBeCloseTo(200)
  })

  it('paints inside its bounds, even where the curve leaves the box of its ends', () => {
    const wide = withCurve(makeConnector('c', 'line', 0, 0, 100, 0, STYLE), [50, -80, 50, 80])
    const bounds = lineType.localBounds(wide)
    expect(bounds.y0).toBeLessThanOrEqual(-80)
    expect(bounds.y1).toBeGreaterThanOrEqual(80)
  })

  it('is hit along the curve, and not along the line between its ends', () => {
    const arc = withCurve(makeConnector('c', 'line', 0, 0, 200, 0, STYLE), [0, 200, 200, 200])
    expect(lineType.hitTest(arc, 100, 150, 2)).toBe(true) // the top of the arc
    expect(lineType.hitTest(arc, 100, 0, 2)).toBe(false) // between the ends
  })

  it('moves along with its ends', () => {
    const moved = arrowType.moved!(curved(), 10, 20)
    expect(curveOf(moved)).toEqual([70, 20, 150, 120])
  })

  it('takes a transform along with its ends', () => {
    const out = arrowType.transformed!(curved(), { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 })
    expect(curveOf(out)).toEqual([120, 0, 280, 200])
  })

  it('goes straight when one end is moved', () => {
    expect(curveOf(withEnd(curved(), 'end', 300, 300))).toBeNull()
  })

  it('counts as straight with a curve that makes no sense', () => {
    const arrow = makeConnector('c', 'arrow', 0, 0, 200, 0, STYLE)
    expect(curveOf({ ...arrow, curve: 'oops' })).toBeNull()
    expect(curveOf({ ...arrow, curve: [1, 2] })).toBeNull()
    expect(curveOf({ ...arrow, curve: [1, 2, 3, null] })).toBeNull()
  })

  it('stays the same object when going straight from straight', () => {
    const arrow = makeConnector('c', 'arrow', 0, 0, 200, 0, STYLE)
    expect(withCurve(arrow, null)).toBe(arrow)
  })
})

describe('gap before an attached end', () => {
  const GAP = 10 // 6 plus half of the line's thickness of 8
  const START = { id: 'a', anchor: 'right' as const }
  const END = { id: 'b', anchor: 'left' as const }

  function drawLinked(type: ItemType, name: string, x: number, start: ArrowLink | null, end: ArrowLink | null) {
    const strokes: [number, number][][] = []
    let points: [number, number][] = []
    const add = (px: number, py: number) => points.push([px, py])
    const ctx = {
      beginPath: () => {
        points = []
      },
      moveTo: add,
      lineTo: add,
      stroke: () => strokes.push(points),
      setLineDash: vi.fn(),
    }
    const item = withLink(withLink(makeConnector('c', name, 0, 0, x, 0, STYLE), 'start', start), 'end', end)
    type.draw(new DrawContext(ctx as unknown as CanvasContext, 1), item)
    return strokes
  }

  it('stops the line and the tip short of the item, at both ends of an arrow', () => {
    const [line, head] = drawLinked(arrowType, 'arrow', 200, START, END)
    expect(line).toEqual([[GAP, 0], [200 - GAP, 0]])
    expect(head[1]).toEqual([200 - GAP, 0])
  })

  it('applies to an arrow attached only at the end without a head', () => {
    const [line, head] = drawLinked(arrowType, 'arrow', 200, START, null)
    expect(line).toEqual([[GAP, 0], [200, 0]])
    expect(head[1]).toEqual([200, 0])
  })

  it('applies to an arrow attached only at its head', () => {
    expect(drawLinked(arrowType, 'arrow', 200, null, END)[0]).toEqual([[0, 0], [200 - GAP, 0]])
  })

  it('applies at each attached end of a double arrow', () => {
    expect(drawLinked(doubleArrowType, 'doubleArrow', 200, START, END)[0]).toEqual([[GAP, 0], [200 - GAP, 0]])
    expect(drawLinked(doubleArrowType, 'doubleArrow', 200, START, null)[0]).toEqual([[GAP, 0], [200, 0]])
  })

  it('applies at each attached end of a line, which has no heads', () => {
    expect(drawLinked(lineType, 'line', 200, START, END)[0]).toEqual([[GAP, 0], [200 - GAP, 0]])
    expect(drawLinked(lineType, 'line', 200, START, null)[0]).toEqual([[GAP, 0], [200, 0]])
    expect(drawLinked(lineType, 'line', 200, null, null)[0]).toEqual([[0, 0], [200, 0]])
  })

  it('shrinks on a short arrow, so its ends never cross', () => {
    const [from, to] = drawLinked(doubleArrowType, 'doubleArrow', 20, START, END)[0]
    expect(from).toEqual([5, 0])
    expect(to).toEqual([15, 0])
  })

  it('keeps a curve coming in the same way', () => {
    const bezier = vi.fn()
    const ctx = { beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), bezierCurveTo: bezier, stroke: vi.fn(), setLineDash: vi.fn() }
    const arrow = withLink(withCurve(makeConnector('c', 'arrow', 0, 0, 200, 200, STYLE), [80, 0, 200, 120]), 'end', END)
    arrowType.draw(new DrawContext(ctx as unknown as CanvasContext, 1), arrow)
    expect(bezier).toHaveBeenCalledWith(80, 0, 200, 120, 200, 200 - GAP)
  })

  it('leaves the saved end on the anchor', () => {
    const arrow = withLink(makeConnector('c', 'arrow', 0, 0, 200, 0, STYLE), 'end', END)
    expect(arrow.points).toEqual([0, 0, 200, 0])
    expect(arrowType.hitTest(arrow, 200, 0, 1)).toBe(true)
  })
})

describe('connector line', () => {
  it('runs all the way to the tip, since an open head has nothing to hide it', () => {
    const [line] = draw(arrowType, 'arrow', 200).strokes
    expect(line.points).toEqual([[0, 0], [200, 0]])
  })

  it('has no head without arrows', () => {
    const { strokes } = draw(lineType, 'line', 200)
    expect(strokes).toHaveLength(1)
    expect(strokes[0].points).toEqual([[0, 0], [200, 0]])
  })
})

describe('arrowhead', () => {
  it('is an open V: two arms leaning back from the tip, stroked and never filled', () => {
    const { strokes, ctx } = draw(arrowType, 'arrow', 200)
    const [armA, tip, armB] = strokes[1].points
    expect(strokes[1].points).toHaveLength(3)
    expect(tip).toEqual([200, 0])
    expect(armA[0]).toBeLessThan(200)
    expect(armA[0]).toBeCloseTo(armB[0])
    expect(armA[1]).toBeCloseTo(-armB[1])
    expect(armA[1]).not.toBeCloseTo(0)
    expect(ctx.fill).not.toHaveBeenCalled()
    expect(ctx.closePath).not.toHaveBeenCalled()
  })

  it('points outwards at both ends of a double arrow', () => {
    const { points } = draw(doubleArrowType, 'doubleArrow', 200).strokes[1]
    expect(points).toHaveLength(6)
    expect(points[1]).toEqual([0, 0])
    expect(points[0][0]).toBeGreaterThan(0)
    expect(points[4]).toEqual([200, 0])
    expect(points[3][0]).toBeLessThan(200)
  })

  it('stays solid on a dashed line', () => {
    const [line, head] = draw(arrowType, 'arrow', 200, 'dashed').strokes
    expect(line.dashed).toBe(true)
    expect(head.dashed).toBe(false)
  })

  it('is never longer than a short arrow', () => {
    const [arm] = draw(arrowType, 'arrow', 4).strokes[1].points
    expect(Math.hypot(arm[0] - 4, arm[1])).toBeCloseTo(4)
  })

  it('shares the length of a short double arrow', () => {
    const [arm] = draw(doubleArrowType, 'doubleArrow', 4).strokes[1].points
    expect(Math.hypot(arm[0], arm[1])).toBeCloseTo(2)
  })

  it('is inside the area the arrow says it paints', () => {
    const [arm] = draw(arrowType, 'arrow', 200).strokes[1].points
    expect(Math.hypot(arm[0] - 200, arm[1])).toBeCloseTo(HEAD_REACH)
    const bounds = arrowType.localBounds(makeConnector('c', 'arrow', 0, 0, 200, 0, STYLE))
    expect(bounds.y0).toBeLessThanOrEqual(Math.min(arm[1], -arm[1]) - STYLE.strokeWidth / 2)
    expect(bounds.y1).toBeGreaterThanOrEqual(Math.max(arm[1], -arm[1]) + STYLE.strokeWidth / 2)
  })
})
