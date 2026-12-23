import type { PageLinks, PageNode, PageType } from '@/features/pages'

// What the graph shows, worked out from the two places that know it: every page in the
// tree is a node, so a page without links still shows, and the links join them.

export interface GraphNode {
  uuid: string
  type: PageType
  title: string
  linkCount: number
}

// A connection: the page holding the reference is the source, and the page it references
// is the target. A→B and B→A are one edge, which is `twoWay`.
export interface GraphEdge {
  source: string
  target: string
  twoWay: boolean
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

const edgeKey = (edge: GraphEdge) => `${edge.source}|${edge.target}|${edge.twoWay}`

export function buildGraph(pages: PageNode[], links: PageLinks): GraphData {
  const byUuid = new Map<string, GraphNode>()
  const addPages = (list: PageNode[]) => {
    for (const page of list) {
      byUuid.set(page.uuid, { uuid: page.uuid, type: page.type, title: page.title, linkCount: 0 })
      if (page.children) addPages(page.children)
    }
  }
  addPages(pages)

  const edges = new Map<string, GraphEdge>()
  for (const [from, targets] of Object.entries(links)) {
    const a = byUuid.get(from)
    if (!a) continue
    for (const to of targets) {
      const b = byUuid.get(to)
      if (!b || a === b) continue // a link to or from a page that's gone isn't drawn

      const [first, second] = from < to ? [from, to] : [to, from]
      const pair = `${first}|${second}`
      const existing = edges.get(pair)
      if (existing) {
        // In a fixed order, as the order the links come in doesn't mean anything.
        if (existing.source !== from) edges.set(pair, { source: first, target: second, twoWay: true })
        continue
      }
      edges.set(pair, { source: from, target: to, twoWay: false })
      a.linkCount++
      b.linkCount++
    }
  }
  return { nodes: [...byUuid.values()], edges: [...edges.values()] }
}

// Whether two graphs hold the same pages and connections, each pointing the same way, so
// the layout has nothing new to work out. Their order doesn't matter, nor do titles.
export function sameStructure(a: GraphData, b: GraphData): boolean {
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false
  const nodes = new Set(a.nodes.map((node) => node.uuid))
  const edges = new Set(a.edges.map(edgeKey))
  return b.nodes.every((node) => nodes.has(node.uuid)) && b.edges.every((edge) => edges.has(edgeKey(edge)))
}
