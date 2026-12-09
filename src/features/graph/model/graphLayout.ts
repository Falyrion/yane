import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { ForceLink, Simulation, SimulationLinkDatum, SimulationNodeDatum } from 'd3-force'
import { sameStructure } from '@/features/graph/model/buildGraph'
import type { GraphData, GraphNode } from '@/features/graph/model/buildGraph'
import type { Box } from '@/features/graph/model/camera'

// Where every node is, worked out by d3-force. It runs on the page, and only while
// there's something left to settle.
//
// The nodes are plain objects outside Vue's reactivity, as d3-force changes them on
// every tick. A node keeps its object for as long as its page exists, so a change to the
// graph leaves everything else where it was.

export interface LayoutNode extends GraphNode, SimulationNodeDatum {
  radius: number
}

export interface LayoutLink extends SimulationLinkDatum<LayoutNode> {
  twoWay: boolean
}

const NODE_RADIUS = 4
const NODE_RADIUS_PER_LINK = 1.6
const NODE_GAP = 3
const LINK_DISTANCE = 90
const REPULSION = -320
// A gentle pull towards the middle. forceCenter wouldn't do, as it only moves the graph
// as a whole, and repulsion would push unconnected nodes further away for as long as the
// simulation ran.
const CENTER_PULL = 0.05
const REHEAT = 0.3 // how much a change to the graph stirs it up, where a new layout is 1
const DRAG_HEAT = 0.3 // how much it's kept moving for while a node is being dragged
const NO_NEIGHBOURS: ReadonlySet<string> = new Set()

export const nodeRadius = (linkCount: number) => NODE_RADIUS + Math.sqrt(linkCount) * NODE_RADIUS_PER_LINK

export class GraphLayout {
  nodes: LayoutNode[] = []
  links: LayoutLink[] = []

  private data: GraphData | null = null
  private neighbours = new Map<string, Set<string>>()
  private readonly simulation: Simulation<LayoutNode, LayoutLink>
  private readonly linkForce: ForceLink<LayoutNode, LayoutLink>

  constructor() {
    this.linkForce = forceLink<LayoutNode, LayoutLink>()
      .id((node) => node.uuid)
      .distance(LINK_DISTANCE)

    this.simulation = forceSimulation<LayoutNode, LayoutLink>()
      .force('link', this.linkForce)
      .force('charge', forceManyBody<LayoutNode>().strength(REPULSION))
      .force('collide', forceCollide<LayoutNode>((node) => node.radius + NODE_GAP))
      .force('x', forceX<LayoutNode>(0).strength(CENTER_PULL))
      .force('y', forceY<LayoutNode>(0).strength(CENTER_PULL))
      .stop()
  }

  // Shows this graph. Only a change to its pages or connections moves anything.
  update(data: GraphData): void {
    const known = new Map(this.nodes.map((node) => [node.uuid, node]))
    const fresh = !this.data
    const changed = !this.data || !sameStructure(this.data, data)
    this.data = data

    if (!changed) {
      for (const node of data.nodes) Object.assign(known.get(node.uuid)!, node)
      return
    }

    this.nodes = data.nodes.map((node) => {
      const radius = nodeRadius(node.linkCount)
      const existing = known.get(node.uuid)
      return existing ? Object.assign(existing, node, { radius }) : { ...node, radius }
    })
    this.links = data.edges.map((edge) => ({ ...edge }))

    this.neighbours = new Map()
    const addNeighbour = (from: string, to: string) => {
      const list = this.neighbours.get(from)
      if (list) list.add(to)
      else this.neighbours.set(from, new Set([to]))
    }
    for (const { source, target } of data.edges) {
      addNeighbour(source, target)
      addNeighbour(target, source)
    }

    this.simulation.nodes(this.nodes)
    this.linkForce.links(this.links)
    if (!fresh) this.simulation.alpha(Math.max(this.simulation.alpha(), REHEAT))
    this.simulation.restart()
  }

  // Calls `onTick` as nodes move, carrying on from where it was left.
  resume(onTick: () => void): void {
    this.simulation.on('tick', onTick)
    if (this.simulation.alpha() >= this.simulation.alphaMin()) this.simulation.restart()
  }

  pause(): void {
    this.simulation.on('tick', null)
    this.simulation.stop()
  }

  // The pages connected to this one.
  neighboursOf(uuid: string): ReadonlySet<string> {
    return this.neighbours.get(uuid) ?? NO_NEIGHBOURS
  }

  // A dragged node stays under the pointer while the simulation keeps running, so the
  // nodes connected to it follow. Every startDrag needs its endDrag, as the simulation
  // would otherwise never settle.
  startDrag(node: LayoutNode): void {
    node.fx = node.x
    node.fy = node.y
    this.simulation.alphaTarget(DRAG_HEAT).restart()
  }

  dragTo(node: LayoutNode, x: number, y: number): void {
    node.fx = x
    node.fy = y
  }

  // Lets go of the node, which rejoins the others as the simulation settles.
  endDrag(node: LayoutNode): void {
    node.fx = null
    node.fy = null
    this.simulation.alphaTarget(0)
  }

  // The node at this world point, if any, or within `tolerance` of it.
  nodeAt(x: number, y: number, tolerance: number): LayoutNode | null {
    // Finds the closest node, in a little more than reach, as it leaves out the very edge.
    const reach = this.nodes.reduce((widest, node) => Math.max(widest, node.radius), 0) + tolerance + 1
    const node = this.simulation.find(x, y, reach)
    if (!node) return null
    return Math.hypot(node.x! - x, node.y! - y) <= node.radius + tolerance ? node : null
  }

  // The box around every node, or null without any.
  bounds(): Box | null {
    if (this.nodes.length === 0) return null
    const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    for (const { x = 0, y = 0, radius } of this.nodes) {
      box.x0 = Math.min(box.x0, x - radius)
      box.y0 = Math.min(box.y0, y - radius)
      box.x1 = Math.max(box.x1, x + radius)
      box.y1 = Math.max(box.y1, y + radius)
    }
    return box
  }
}
