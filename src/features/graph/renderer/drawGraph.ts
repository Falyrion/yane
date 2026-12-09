import type { Camera } from '@/features/graph/model/camera'
import type { LayoutLink, LayoutNode } from '@/features/graph/model/graphLayout'
import type { PageType } from '@/features/pages'

export interface GraphColors {
  link: string
  label: string
  highlight: string // the hovered node, its links, its neighbours and their titles
  nodes: Record<PageType, string>
}

// The hovered node and the pages connected to it. `amount` runs from 0 to 1 as the
// highlight fades in, and everything else dims with it.
export interface GraphHighlight {
  uuid: string
  neighbours: ReadonlySet<string>
  amount: number
}

export interface GraphFrame {
  width: number // CSS pixels
  height: number
  dpr: number // device pixels per CSS pixel
  camera: Camera
  nodes: LayoutNode[]
  links: LayoutLink[]
  colors: GraphColors
  fontFamily: string
  highlight: GraphHighlight | null
  arrows: boolean // whether lines show which way they point
}

// -----------------------------------------------------------------------
// Define styling values for nodes and lines
// -----------------------------------------------------------------------

const LINK_WIDTH_PX = 2
const MIN_NODE_RADIUS_PX = 6.5 // so a zoomed out graph doesn't fade into nothing
const DIMMED_OPACITY = 0.2

const ARROW_LENGTH_PX = 10
const ARROW_WIDTH_PX = 10

const LABEL_SIZE_PX = 14  // Font size of the node title
const LABEL_GAP_PX = 6 // Gap between a node and its title
const LABEL_MAX_CHARS = 28 // a longer title is cut short, unless its node is hovered
const LABEL_MARGIN_PX = 150 // a title this far off screen could still reach onto it
const LABEL_FADE_START_ZOOM = 0.6 // below this zoom only highlighted nodes have titles
const LABEL_FADE_END_ZOOM = 0.9 // and from here on they all do, in full
const LABEL_MIN_OPACITY = 0.01 // fainter than this isn't worth drawing

// -----------------------------------------------------------------------

// How visible titles are at this zoom.
export function labelOpacity(zoom: number): number {
  const amount = (zoom - LABEL_FADE_START_ZOOM) / (LABEL_FADE_END_ZOOM - LABEL_FADE_START_ZOOM)
  return Math.min(1, Math.max(0, amount))
}

export function shortLabel(title: string): string {
  return title.length > LABEL_MAX_CHARS ? `${title.slice(0, LABEL_MAX_CHARS - 1).trimEnd()}…` : title
}

function strokeLinks(ctx: CanvasRenderingContext2D, links: LayoutLink[], include: (link: LayoutLink) => boolean, color: string, opacity: number) {
  ctx.beginPath()
  for (const link of links) {
    if (!include(link)) continue
    const source = link.source as LayoutNode
    const target = link.target as LayoutNode
    ctx.moveTo(source.x!, source.y!)
    ctx.lineTo(target.x!, target.y!)
  }
  ctx.globalAlpha = opacity
  ctx.strokeStyle = color
  ctx.stroke()
}

// A head on each line that has room for one, its tip on the edge of the dot it points at.
// A line too short for its heads goes without, as they'd only cover the dots.
function fillArrows(ctx: CanvasRenderingContext2D, links: LayoutLink[], include: (link: LayoutLink) => boolean, color: string, opacity: number, zoom: number, minRadius: number) {
  const length = ARROW_LENGTH_PX / zoom
  const halfWidth = ARROW_WIDTH_PX / 2 / zoom

  const addHead = (ux: number, uy: number, tip: LayoutNode, inset: number) => {
    const tipX = tip.x! - ux * inset
    const tipY = tip.y! - uy * inset
    const baseX = tipX - ux * length
    const baseY = tipY - uy * length
    ctx.moveTo(tipX, tipY)
    ctx.lineTo(baseX - uy * halfWidth, baseY + ux * halfWidth)
    ctx.lineTo(baseX + uy * halfWidth, baseY - ux * halfWidth)
    ctx.closePath()
  }

  ctx.beginPath()
  for (const link of links) {
    if (!include(link)) continue
    const source = link.source as LayoutNode
    const target = link.target as LayoutNode
    const dx = target.x! - source.x!
    const dy = target.y! - source.y!
    const distance = Math.hypot(dx, dy)
    const sourceRadius = Math.max(source.radius, minRadius)
    const targetRadius = Math.max(target.radius, minRadius)
    if (distance - sourceRadius - targetRadius < length * (link.twoWay ? 2 : 1)) continue

    addHead(dx / distance, dy / distance, target, targetRadius)
    if (link.twoWay) addHead(-dx / distance, -dy / distance, source, sourceRadius)
  }
  ctx.globalAlpha = opacity
  ctx.fillStyle = color
  ctx.fill()
}

function fillNodes(ctx: CanvasRenderingContext2D, nodes: LayoutNode[], include: (node: LayoutNode) => boolean, color: string, opacity: number, minRadius: number) {
  ctx.beginPath()
  for (const node of nodes) {
    if (!include(node)) continue
    const radius = Math.max(node.radius, minRadius)
    ctx.moveTo(node.x! + radius, node.y!)
    ctx.arc(node.x!, node.y!, radius, 0, Math.PI * 2)
  }
  ctx.globalAlpha = opacity
  ctx.fillStyle = color
  ctx.fill()
}

// Links and nodes go in as few paths as they can, which is what keeps a large graph cheap
// to draw: one per colour and opacity.
function drawShapes(ctx: CanvasRenderingContext2D, frame: GraphFrame) {
  const { dpr, camera, nodes, links, colors, highlight, arrows } = frame
  const scale = dpr * camera.zoom
  const minRadius = MIN_NODE_RADIUS_PX / camera.zoom
  const types = Object.keys(colors.nodes) as PageType[]

  ctx.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale)
  ctx.lineWidth = LINK_WIDTH_PX / camera.zoom

  const paintLinks = (include: (link: LayoutLink) => boolean, color: string, opacity: number) => {
    strokeLinks(ctx, links, include, color, opacity)
    if (arrows) fillArrows(ctx, links, include, color, opacity, camera.zoom, minRadius)
  }

  if (!highlight) {
    paintLinks(() => true, colors.link, 1)
    for (const type of types) fillNodes(ctx, nodes, (node) => node.type === type, colors.nodes[type], 1, minRadius)
    return
  }

  const { uuid, neighbours, amount } = highlight
  const dimmed = 1 - amount * (1 - DIMMED_OPACITY)
  const touchesHovered = (link: LayoutLink) => (link.source as LayoutNode).uuid === uuid || (link.target as LayoutNode).uuid === uuid
  const isLit = (node: LayoutNode) => node.uuid === uuid || neighbours.has(node.uuid)

  paintLinks((link) => !touchesHovered(link), colors.link, dimmed)
  paintLinks(touchesHovered, colors.link, 1)
  paintLinks(touchesHovered, colors.highlight, amount)

  for (const type of types) {
    fillNodes(ctx, nodes, (node) => node.type === type && !isLit(node), colors.nodes[type], dimmed, minRadius)
    fillNodes(ctx, nodes, (node) => node.type === type && isLit(node), colors.nodes[type], 1, minRadius)
  }
  fillNodes(ctx, nodes, isLit, colors.highlight, amount, minRadius)
}

// Above their nodes, in screen pixels, so titles keep their size at every zoom.
function drawLabels(ctx: CanvasRenderingContext2D, frame: GraphFrame) {
  const { width, height, dpr, camera, nodes, colors, fontFamily, highlight } = frame
  const base = labelOpacity(camera.zoom)
  if (base === 0 && !highlight) return

  const lit = highlight ? Math.max(base, highlight.amount) : 0
  const dimmed = highlight ? base * (1 - highlight.amount * (1 - DIMMED_OPACITY)) : base
  const minRadius = MIN_NODE_RADIUS_PX / camera.zoom

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.font = `${LABEL_SIZE_PX}px ${fontFamily}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.fillStyle = colors.label

  // Lit titles go last, to come out on top of the others, with the hovered node's on top of all.
  let hovered: { title: string, x: number, y: number } | null = null
  const neighbours: { title: string, x: number, y: number }[] = []
  for (const node of nodes) {
    const isHovered = node.uuid === highlight?.uuid
    const isNeighbour = !!highlight?.neighbours.has(node.uuid)
    const opacity = isHovered || isNeighbour ? lit : dimmed
    if (opacity < LABEL_MIN_OPACITY) continue

    const x = (node.x! - camera.x) * camera.zoom
    const y = (node.y! - Math.max(node.radius, minRadius) - camera.y) * camera.zoom - LABEL_GAP_PX
    if (isHovered) {
      hovered = { title: node.title, x, y }
      continue
    }
    if (x < -LABEL_MARGIN_PX || x > width + LABEL_MARGIN_PX || y < 0 || y > height + LABEL_SIZE_PX) continue

    if (isNeighbour) {
      neighbours.push({ title: shortLabel(node.title), x, y })
      continue
    }
    ctx.globalAlpha = opacity
    ctx.fillText(shortLabel(node.title), x, y)
  }

  // They fade from one colour to the other along with the highlight.
  const drawLit = (color: string, opacity: number) => {
    if (opacity < LABEL_MIN_OPACITY) return
    ctx.globalAlpha = opacity
    ctx.fillStyle = color
    for (const { title, x, y } of neighbours) ctx.fillText(title, x, y)
    if (hovered) ctx.fillText(hovered.title, hovered.x, hovered.y)
  }
  const amount = highlight?.amount ?? 0
  drawLit(colors.label, lit * (1 - amount))
  drawLit(colors.highlight, lit * amount)
}

export function drawGraph(ctx: CanvasRenderingContext2D, frame: GraphFrame): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, frame.width * frame.dpr, frame.height * frame.dpr)
  drawShapes(ctx, frame)
  drawLabels(ctx, frame)
  ctx.globalAlpha = 1
}
