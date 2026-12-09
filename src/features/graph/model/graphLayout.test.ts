import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildGraph } from './buildGraph'
import { GraphLayout, nodeRadius } from './graphLayout'
import { graphMemoryFor } from './graphMemory'
import type { PageNode } from '@/features/pages'

const pages = (...uuids: string[]): PageNode[] => uuids.map((uuid) => ({ uuid, type: 'note', title: uuid }))

const open: GraphLayout[] = []

function layoutOf(...args: Parameters<typeof buildGraph>) {
  const layout = new GraphLayout()
  open.push(layout)
  layout.update(buildGraph(...args))
  return layout
}

const simulationOf = (layout: GraphLayout) => (layout as unknown as { simulation: { tick(count: number): void, alpha(value?: number): number } }).simulation

// Runs the layout until it has settled, without waiting for frames.
function settle(layout: GraphLayout) {
  layout.pause()
  simulationOf(layout).tick(400)
}

const positions = (layout: GraphLayout) => layout.nodes.map(({ uuid, x, y }) => ({ uuid, x, y }))
const nodeOf = (layout: GraphLayout, uuid: string) => layout.nodes.find((node) => node.uuid === uuid)!
const distance = (a: { x?: number, y?: number }, b: { x?: number, y?: number }) => Math.hypot(a.x! - b.x!, a.y! - b.y!)

afterEach(() => {
  for (const layout of open.splice(0)) layout.pause()
})

describe('GraphLayout', () => {
  it('places every node', () => {
    const layout = layoutOf(pages('a', 'b', 'c'), { a: ['b'] })
    settle(layout)
    for (const node of layout.nodes) {
      expect(Number.isFinite(node.x)).toBe(true)
      expect(Number.isFinite(node.y)).toBe(true)
    }
  })

  it('handles a graph with no pages', () => {
    const layout = layoutOf([], {})
    settle(layout)
    expect(layout.nodes).toEqual([])
    expect(layout.bounds()).toBeNull()
    expect(layout.nodeAt(0, 0, 10)).toBeNull()
  })

  it('makes a node with more connections bigger', () => {
    const layout = layoutOf(pages('hub', 'a', 'b', 'c', 'alone'), { hub: ['a', 'b', 'c'] })
    expect(nodeOf(layout, 'hub').radius).toBeGreaterThan(nodeOf(layout, 'a').radius)
    expect(nodeOf(layout, 'a').radius).toBeGreaterThan(nodeOf(layout, 'alone').radius)
    expect(nodeOf(layout, 'alone').radius).toBe(nodeRadius(0))
  })

  it('keeps connected pages closer together than unconnected ones', () => {
    const layout = layoutOf(pages('a', 'b', 'c', 'd', 'e', 'f'), { a: ['b'] })
    settle(layout)
    const unconnected = ['c', 'd', 'e', 'f'].map((uuid) => distance(nodeOf(layout, 'a'), nodeOf(layout, uuid)))
    expect(distance(nodeOf(layout, 'a'), nodeOf(layout, 'b'))).toBeLessThan(Math.max(...unconnected))
  })

  it("doesn't let unconnected pages drift away", () => {
    const uuids = Array.from({ length: 60 }, (_, i) => `page-${i}`)
    const layout = layoutOf(pages(...uuids), {})
    settle(layout)
    for (const node of layout.nodes) expect(Math.hypot(node.x!, node.y!)).toBeLessThan(600)
  })

  it('leaves nodes where they are when only a title changed', () => {
    const layout = layoutOf(pages('a', 'b'), { a: ['b'] })
    settle(layout)
    const before = positions(layout)

    layout.update(buildGraph([{ uuid: 'a', type: 'note', title: 'Renamed' }, ...pages('b')], { a: ['b'] }))

    expect(positions(layout)).toEqual(before)
    expect(nodeOf(layout, 'a').title).toBe('Renamed')
  })

  it("doesn't start moving again when nothing changed", () => {
    const layout = layoutOf(pages('a', 'b'), {})
    settle(layout)
    const onTick = vi.fn()
    layout.resume(onTick)
    layout.update(buildGraph(pages('a', 'b'), {}))
    expect(onTick).not.toHaveBeenCalled()
    expect((layout as unknown as { simulation: { alpha(): number } }).simulation.alpha()).toBeLessThan(0.3)
  })

  it('keeps node objects across a change, and stirs the layout up', () => {
    const layout = layoutOf(pages('a', 'b'), {})
    settle(layout)
    const a = nodeOf(layout, 'a')
    const before = { x: a.x, y: a.y }

    layout.update(buildGraph(pages('a', 'b', 'c'), { a: ['c'] }))

    expect(nodeOf(layout, 'a')).toBe(a)
    expect({ x: a.x, y: a.y }).toEqual(before)
    expect((layout as unknown as { simulation: { alpha(): number } }).simulation.alpha()).toBeGreaterThanOrEqual(0.3)
    expect(layout.links[0].source).toBe(a)
  })

  it('drops the nodes and links of a deleted page', () => {
    const layout = layoutOf(pages('a', 'b'), { a: ['b'] })
    layout.update(buildGraph(pages('a'), { a: ['b'] }))
    expect(layout.nodes.map((node) => node.uuid)).toEqual(['a'])
    expect(layout.links).toEqual([])
  })

  it('knows which pages a page is connected to, whichever way the link points', () => {
    const layout = layoutOf(pages('a', 'b', 'c', 'd'), { a: ['b'], c: ['a'] })
    expect([...layout.neighboursOf('a')].sort()).toEqual(['b', 'c'])
    expect([...layout.neighboursOf('b')]).toEqual(['a'])
    expect(layout.neighboursOf('d').size).toBe(0)
    expect(layout.neighboursOf('gone').size).toBe(0)
  })

  it('updates neighbours when connections change', () => {
    const layout = layoutOf(pages('a', 'b', 'c'), { a: ['b'] })
    layout.update(buildGraph(pages('a', 'b', 'c'), { a: ['c'] }))
    expect([...layout.neighboursOf('a')]).toEqual(['c'])
    expect(layout.neighboursOf('b').size).toBe(0)
  })

  it('keeps a dragged node where it is put, while connected nodes follow', () => {
    const layout = layoutOf(pages('a', 'b'), { a: ['b'] })
    settle(layout)
    const a = nodeOf(layout, 'a')
    const b = nodeOf(layout, 'b')

    layout.startDrag(a)
    layout.dragTo(a, 500, 500)
    simulationOf(layout).tick(100)
    layout.pause()

    expect(a.x).toBe(500)
    expect(a.y).toBe(500)
    expect(distance(a, b)).toBeLessThan(150)
  })

  it('keeps the simulation going during a drag, and lets it settle after', () => {
    const layout = layoutOf(pages('a', 'b'), {})
    settle(layout)
    const a = nodeOf(layout, 'a')

    layout.startDrag(a)
    simulationOf(layout).tick(400)
    expect(simulationOf(layout).alpha()).toBeGreaterThan(0.1)

    layout.endDrag(a)
    expect(a.fx).toBeNull()
    expect(a.fy).toBeNull()
    simulationOf(layout).tick(400)
    layout.pause()
    expect(simulationOf(layout).alpha()).toBeLessThan(0.001)
  })

  it('lets a released node move again', () => {
    const layout = layoutOf(pages('a', 'b'), { a: ['b'] })
    settle(layout)
    const a = nodeOf(layout, 'a')

    layout.startDrag(a)
    layout.dragTo(a, 500, 500)
    layout.endDrag(a)
    a.x = 500
    a.y = 500
    simulationOf(layout).alpha(1)
    simulationOf(layout).tick(200)
    layout.pause()

    expect(Math.hypot(a.x, a.y)).toBeLessThan(300)
  })

  it('finds the node at a point, within its radius and the tolerance', () => {
    const layout = layoutOf(pages('a'), {})
    settle(layout)
    const a = nodeOf(layout, 'a')
    a.x = 100
    a.y = 100

    expect(layout.nodeAt(100, 100, 0)).toBe(a)
    expect(layout.nodeAt(100 + a.radius, 100, 0)).toBe(a)
    expect(layout.nodeAt(100 + a.radius + 3, 100, 0)).toBeNull()
    expect(layout.nodeAt(100 + a.radius + 3, 100, 4)).toBe(a)
  })

  it('reports the box around all nodes, radius included', () => {
    const layout = layoutOf(pages('a', 'b'), {})
    settle(layout)
    Object.assign(nodeOf(layout, 'a'), { x: -10, y: 5 })
    Object.assign(nodeOf(layout, 'b'), { x: 20, y: 30 })
    const r = nodeRadius(0)
    expect(layout.bounds()).toEqual({ x0: -10 - r, y0: 5 - r, x1: 20 + r, y1: 30 + r })
  })

  it('tells whoever is listening as nodes move, and stops when paused', async () => {
    const layout = new GraphLayout()
    open.push(layout)
    const onTick = vi.fn()
    layout.resume(onTick)
    layout.update(buildGraph(pages('a', 'b'), {}))

    await vi.waitFor(() => expect(onTick).toHaveBeenCalled())

    layout.pause()
    const ticks = onTick.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(onTick).toHaveBeenCalledTimes(ticks)
  })
})

describe('graphMemoryFor', () => {
  it('gives the same layout and camera back for one workspace', () => {
    const first = graphMemoryFor('workspace-1')
    first.camera = { x: 1, y: 2, zoom: 3 }
    expect(graphMemoryFor('workspace-1')).toBe(first)
  })

  it('starts over for another workspace', () => {
    const first = graphMemoryFor('workspace-1')
    first.camera = { x: 1, y: 2, zoom: 3 }

    const second = graphMemoryFor('workspace-2')
    expect(second.layout).not.toBe(first.layout)
    expect(second.camera).toBeNull()
  })
})
