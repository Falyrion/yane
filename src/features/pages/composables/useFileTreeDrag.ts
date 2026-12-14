import { reactive } from 'vue'

// App-level singleton for drag-and-drop reordering of the file tree. Only one
// drag is ever in flight, so the state lives at module scope (like the context
// menu / collapse singletons): the row being dragged writes `sourceUuid`, the
// row currently under the cursor writes `targetUuid` + `position`, and every
// FileTree row reads this state to draw its drop indicator.

// Where the dragged node would land relative to the row under the cursor:
//  - 'before' / 'after' : reorder as a sibling just above / below the target
//  - 'inside'           : nest into the target page as a child (reparent)
export type DropPosition = 'before' | 'after' | 'inside'

// The position for a drop at `clientY` on `row`. Every page takes all three.
export function dropPositionAt(row: HTMLElement, clientY: number): DropPosition {
  const { top, height } = row.getBoundingClientRect()
  const ratio = (clientY - top) / height
  return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
}

interface DragState {
  sourceUuid: string | null   // node being dragged (null = no drag in flight)
  targetUuid: string | null   // row currently under the cursor (null = none)
  position: DropPosition | null
}

const state = reactive<DragState>({
  sourceUuid: null,
  targetUuid: null,
  position: null,
})

// Begin dragging `uuid`.
function start(uuid: string) {
  state.sourceUuid = uuid
}

// Mark the row + position the drop would use (called on dragover for a valid
// target). Only set for targets `canMoveNode` accepts, so the indicator never
// promises a move the store would reject.
function setTarget(uuid: string, position: DropPosition) {
  state.targetUuid = uuid
  state.position = position
}

// Drop the current target highlight without ending the drag (cursor moved off a
// valid target).
function clearTarget() {
  state.targetUuid = null
  state.position = null
}

// End the drag entirely (on drop or dragend).
function clear() {
  state.sourceUuid = null
  state.targetUuid = null
  state.position = null
}

export function useFileTreeDrag() {
  return { state, start, setTarget, clearTarget, clear }
}
