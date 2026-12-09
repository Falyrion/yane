import { GraphLayout } from '@/features/graph/model/graphLayout'
import type { Camera } from '@/features/graph/model/camera'

// What the graph view keeps between visits, so its layout doesn't start over each time
// it's opened. It's only held while the app runs, and belongs to one workspace.
export interface GraphMemory {
  layout: GraphLayout
  camera: Camera | null // null until the user has moved the view
}

let memory: { root: string | null, graph: GraphMemory } | null = null

export function graphMemoryFor(root: string | null): GraphMemory {
  if (memory?.root !== root) memory = { root, graph: { layout: new GraphLayout(), camera: null } }
  return memory.graph
}
