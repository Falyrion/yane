import { describe, expect, it } from 'vitest'
import { drawGraph, labelOpacity, shortLabel } from './drawGraph'
import type { GraphFrame } from './drawGraph'
import type { LayoutLink, LayoutNode } from '@/features/graph/model/graphLayout'

const colors = { link: 'link', label: 'label', highlight: 'highlight', nodes: { note: 'note', whiteboard: 'board' } }

function node(uuid: string, x: number, y: number, title = `Page ${uuid}`): LayoutNode {
  return { uuid, type: 'note', title, linkCount: 0, radius: 5, x, y }
}

// A hub joined to one neighbour, and one page on its own.
const hub = node('hub', 100, 100)
const neighbour = node('neighbour', 200, 100)
const other = node('other', 100, 200)
const nodes = [hub, neighbour, other]
const links: LayoutLink[] = [{ source: hub, target: neighbour, twoWay: false }]

interface Painted { color: string, opacity: number, count: number }

// What gets drawn, on a canvas that does nothing else.
function draw(overrides: Partial<GraphFrame> = {}) {
  const texts: { text: string, x: number, y: number, opacity: number, color: string }[] = []
  const fills: Painted[] = []
  const strokes: Painted[] = []
  const moves: [number, number][] = []
  let pending = 0
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    beginPath() { pending = 0 },
    moveTo(x: number, y: number) { pending++; moves.push([x, y]) },
    lineTo() {},
    closePath() {},
    arc() {},
    setTransform() {},
    clearRect() {},
    fill() { fills.push({ color: ctx.fillStyle, opacity: ctx.globalAlpha, count: pending }) },
    stroke() { strokes.push({ color: ctx.strokeStyle, opacity: ctx.globalAlpha, count: pending }) },
    fillText(text: string, x: number, y: number) { texts.push({ text, x, y, opacity: ctx.globalAlpha, color: ctx.fillStyle }) },
  }
  drawGraph(ctx as unknown as CanvasRenderingContext2D, {
    width: 800,
    height: 600,
    dpr: 1,
    camera: { x: 0, y: 0, zoom: 1 },
    nodes,
    links,
    colors,
    fontFamily: 'sans-serif',
    highlight: null,
    arrows: false,
    ...overrides,
  })
  return { texts, moves, fills: fills.filter((fill) => fill.count > 0), strokes: strokes.filter((stroke) => stroke.count > 0), endOpacity: ctx.globalAlpha }
}

const titles = (drawn: ReturnType<typeof draw>) => drawn.texts.map((text) => text.text)
const highlightOn = (uuid: string, neighbours: string[], amount = 1) => ({ uuid, neighbours: new Set(neighbours), amount })

describe('labelOpacity', () => {
  it('fades titles in with zoom', () => {
    expect(labelOpacity(0.1)).toBe(0)
    expect(labelOpacity(0.6)).toBe(0)
    expect(labelOpacity(0.75)).toBeCloseTo(0.5)
    expect(labelOpacity(0.9)).toBeCloseTo(1)
    expect(labelOpacity(4)).toBe(1)
  })
})

describe('shortLabel', () => {
  it('leaves a short title alone', () => {
    expect(shortLabel('Roadmap')).toBe('Roadmap')
  })

  it('cuts a long one short', () => {
    const label = shortLabel('A very long title that goes on and on and on')
    expect(label.length).toBeLessThanOrEqual(28)
    expect(label.endsWith('…')).toBe(true)
  })
})

describe('drawGraph without a highlight', () => {
  it('draws everything in one path per colour', () => {
    const { fills, strokes } = draw()
    expect(strokes).toEqual([{ color: 'link', opacity: 1, count: 1 }])
    expect(fills).toEqual([{ color: 'note', opacity: 1, count: 3 }])
  })

  it('shows every title when zoomed in', () => {
    expect(titles(draw())).toEqual(['Page hub', 'Page neighbour', 'Page other'])
  })

  it('shows no titles when zoomed out', () => {
    expect(draw({ camera: { x: 0, y: 0, zoom: 0.3 } }).texts).toEqual([])
  })

  it('places a title above its node, at the same size at every zoom', () => {
    const near = draw({ camera: { x: 0, y: 0, zoom: 2 } }).texts[0]
    expect(near.x).toBe(200)
    expect(near.y).toBe((100 - 5) * 2 - 6)
  })

  it('leaves out titles that are off screen', () => {
    expect(titles(draw({ camera: { x: 400, y: 0, zoom: 1 }, width: 100 }))).toEqual([])
    expect(titles(draw({ height: 50 }))).toEqual([])
    expect(titles(draw({ camera: { x: 150, y: 0, zoom: 1 }, width: 100 }))).toHaveLength(3) // could reach onto it
  })

  it('cuts long titles short', () => {
    const long = node('long', 100, 100, 'A very long title that goes on and on and on')
    expect(titles(draw({ nodes: [long], links: [] }))[0]).toBe(shortLabel(long.title))
  })

  it('leaves the canvas at full opacity', () => {
    expect(draw({ highlight: highlightOn('hub', ['neighbour'], 0.5) }).endOpacity).toBe(1)
  })
})

describe('drawGraph with arrows', () => {
  // Zoomed in far enough for the nodes' own radius of 5 to count, not the smallest one.
  const zoomedIn = { camera: { x: 0, y: 0, zoom: 2 }, arrows: true }
  // One above the other, so a tip can't be mistaken for where a dot's own path starts.
  const below = node('below', 100, 200)
  const upright = { ...zoomedIn, nodes: [hub, below] }

  it('draws no heads when they are off', () => {
    expect(draw().fills.some((fill) => fill.color === 'link')).toBe(false)
  })

  it('puts the tip on the edge of the dot the line points at', () => {
    const { fills, moves } = draw({ ...upright, links: [{ source: hub, target: below, twoWay: false }] })
    expect(fills).toContainEqual({ color: 'link', opacity: 1, count: 1 })
    expect(moves).toContainEqual([100, 195])
    expect(moves).not.toContainEqual([100, 105])
  })

  it('points the other way for a link the other way round', () => {
    const { moves } = draw({ ...upright, links: [{ source: below, target: hub, twoWay: false }] })
    expect(moves).toContainEqual([100, 105])
    expect(moves).not.toContainEqual([100, 195])
  })

  it('puts a head on both ends of a two-way link', () => {
    const { fills, moves } = draw({ ...upright, links: [{ source: hub, target: below, twoWay: true }] })
    expect(fills).toContainEqual({ color: 'link', opacity: 1, count: 2 })
    expect(moves).toContainEqual([100, 195])
    expect(moves).toContainEqual([100, 105])
  })

  it('leaves the head off a line with no room for it', () => {
    const near = node('near', 112, 100)
    const { fills } = draw({ ...zoomedIn, nodes: [hub, near], links: [{ source: hub, target: near, twoWay: false }] })
    expect(fills.some((fill) => fill.color === 'link')).toBe(false)
  })

  it('leaves a two-way line with room for only one head without any', () => {
    const near = node('near', 118, 100)
    const oneWay = draw({ ...zoomedIn, nodes: [hub, near], links: [{ source: hub, target: near, twoWay: false }] })
    const twoWay = draw({ ...zoomedIn, nodes: [hub, near], links: [{ source: hub, target: near, twoWay: true }] })
    expect(oneWay.fills.some((fill) => fill.color === 'link')).toBe(true)
    expect(twoWay.fills.some((fill) => fill.color === 'link')).toBe(false)
  })

  it('keeps heads the same size on screen at every zoom', () => {
    const tipAndBase = (zoom: number) => {
      const lines: [number, number][] = []
      const ctx = {
        globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 0, font: '', textAlign: '', textBaseline: '',
        beginPath() {}, moveTo() {}, closePath() {}, arc() {}, setTransform() {}, clearRect() {}, fill() {}, stroke() {}, fillText() {},
        lineTo(x: number, y: number) { lines.push([x, y]) },
      }
      drawGraph(ctx as unknown as CanvasRenderingContext2D, { width: 800, height: 600, dpr: 1, camera: { x: 0, y: 0, zoom }, nodes, links, colors, fontFamily: 'sans-serif', highlight: null, arrows: true })
      return lines[1][1] - lines[2][1] // lines[0] is the link itself, then the two corners of the head
    }
    expect(tipAndBase(2)).toBeCloseTo(tipAndBase(1) / 2)
  })

  it('highlights the heads of links touching the hovered node, and dims the others', () => {
    const joined = draw({ ...zoomedIn, highlight: highlightOn('hub', ['neighbour']) })
    expect(joined.fills).toContainEqual({ color: 'highlight', opacity: 1, count: 1 })
    const apart = draw({ ...zoomedIn, highlight: highlightOn('other', []) })
    expect(apart.fills).toContainEqual({ color: 'link', opacity: expect.closeTo(0.2), count: 1 })
  })
})

describe('drawGraph with a highlight', () => {
  it('dims what is not connected to the hovered node', () => {
    const { fills } = draw({ highlight: highlightOn('hub', ['neighbour']) })
    expect(fills).toContainEqual({ color: 'note', opacity: expect.closeTo(0.2), count: 1 })
    expect(fills).toContainEqual({ color: 'note', opacity: 1, count: 2 })
  })

  it('paints the hovered node, its neighbours and its links in the highlight colour', () => {
    const { fills, strokes } = draw({ highlight: highlightOn('hub', ['neighbour']) })
    expect(fills).toContainEqual({ color: 'highlight', opacity: 1, count: 2 })
    expect(strokes).toContainEqual({ color: 'highlight', opacity: 1, count: 1 })
  })

  it('dims a link that does not touch the hovered node', () => {
    const { strokes } = draw({ highlight: highlightOn('other', []) })
    expect(strokes).toContainEqual({ color: 'link', opacity: expect.closeTo(0.2), count: 1 })
    expect(strokes.some((stroke) => stroke.color === 'highlight')).toBe(false)
  })

  it('fades with its amount', () => {
    const { fills } = draw({ highlight: highlightOn('hub', ['neighbour'], 0.5) })
    expect(fills).toContainEqual({ color: 'note', opacity: expect.closeTo(0.6), count: 1 })
    expect(fills).toContainEqual({ color: 'highlight', opacity: 0.5, count: 2 })
  })

  it('titles the hovered node and its neighbours even when zoomed out', () => {
    const drawn = draw({ camera: { x: 0, y: 0, zoom: 0.3 }, highlight: highlightOn('hub', ['neighbour']) })
    expect(titles(drawn).sort()).toEqual(['Page hub', 'Page neighbour'])
  })

  it('dims the other titles when zoomed in', () => {
    const drawn = draw({ highlight: highlightOn('hub', ['neighbour']) })
    expect(drawn.texts.find((text) => text.text === 'Page other')?.opacity).toBeCloseTo(0.2)
    expect(drawn.texts.find((text) => text.text === 'Page neighbour')?.opacity).toBe(1)
  })

  it('draws the titles of neighbours in the highlight colour, cut short', () => {
    const long = node('long', 200, 100, 'A very long title that goes on and on and on')
    const drawn = draw({ nodes: [hub, long, other], links: [], highlight: highlightOn('hub', ['long']) })
    expect(drawn.texts.find((text) => text.text === shortLabel(long.title))).toMatchObject({ color: 'highlight', opacity: 1 })
    expect(drawn.texts.find((text) => text.text === 'Page other')?.color).toBe('label')
  })

  it('fades lit titles into the highlight colour along with the highlight', () => {
    const drawn = draw({ highlight: highlightOn('hub', ['neighbour'], 0.25) })
    const neighbourTitles = drawn.texts.filter((text) => text.text === 'Page neighbour')
    expect(neighbourTitles).toEqual([
      expect.objectContaining({ color: 'label', opacity: 0.75 }),
      expect.objectContaining({ color: 'highlight', opacity: 0.25 }),
    ])
  })

  it('draws the title of the hovered node last, in full, in the highlight colour', () => {
    const long = node('long', 100, 100, 'A very long title that goes on and on and on')
    const drawn = draw({ nodes: [long, neighbour], links: [], highlight: highlightOn('long', ['neighbour']) })
    expect(drawn.texts.at(-1)).toMatchObject({ text: long.title, color: 'highlight', opacity: 1 })
  })
})
