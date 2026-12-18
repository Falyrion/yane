import type { Box } from '@/features/editor-whiteboard/model/geometry'

// The board's grid: the dots it draws, and what moving and resizing snap to when the
// board has snapping on. Snapping always uses this cell, even when zoomed out so far
// that the drawn grid leaves out dots.

export const GRID_CELL = 24 // world units between grid lines

// How far an edge has to move to count as moved, against rounding on the way in.
const MOVED = 0.01

// Never -0, which would read as a change from 0.
export const nearestLine = (value: number): number => Math.round(value / GRID_CELL) * GRID_CELL || 0

// The move nearest to dx, dy that puts a box's top-left corner on the grid.
export function snappedMove(box: Box, dx: number, dy: number): { dx: number, dy: number } {
  return { dx: nearestLine(box.x0 + dx) - box.x0, dy: nearestLine(box.y0 + dy) - box.y0 }
}

// One axis of a shape being drawn from where the press was to where the pointer is: both
// ends on the nearest grid lines, and at least a cell apart. When both ends round to the
// same line, the shape takes the cell on the pointer's side of it.
export function snappedDrawSpan(from: number, to: number): [number, number] {
  const start = nearestLine(from)
  const end = nearestLine(to)
  if (end !== start) return [start, end]
  return [start, to >= start ? start + GRID_CELL : start - GRID_CELL]
}

// One axis of a resize: the edges the pointer moved go to the nearest grid line, and the
// box stays at least a cell across. An edge that stayed put stays where it is.
function snappedSpan(from0: number, from1: number, to0: number, to1: number): [number, number] {
  const moved0 = Math.abs(to0 - from0) > MOVED
  const moved1 = Math.abs(to1 - from1) > MOVED
  if (moved0 && moved1) {
    const a = nearestLine(to0)
    return [a, Math.max(nearestLine(to1), a + GRID_CELL)]
  }
  if (moved1) return [to0, Math.max(nearestLine(to1), to0 + GRID_CELL)]
  if (moved0) return [Math.min(nearestLine(to0), to1 - GRID_CELL), to1]
  return [to0, to1]
}

// A box being resized from `from` to `to`, with the edges that moved on grid lines. One
// that keeps its proportions can't have both on lines, so its sides do, and its height
// follows from the width.
export function snappedResize(from: Box, to: Box, keepRatio: boolean): Box {
  const [x0, x1] = snappedSpan(from.x0, from.x1, to.x0, to.x1)
  if (!keepRatio || to.x1 - to.x0 <= 0) {
    const [y0, y1] = snappedSpan(from.y0, from.y1, to.y0, to.y1)
    return { x0, y0, x1, y1 }
  }
  const h = ((x1 - x0) * (to.y1 - to.y0)) / (to.x1 - to.x0)
  // The edge that didn't move stays put. If neither did, the box keeps its middle.
  if (Math.abs(to.y0 - from.y0) <= MOVED) return { x0, y0: to.y0, x1, y1: to.y0 + h }
  if (Math.abs(to.y1 - from.y1) <= MOVED) return { x0, y0: to.y1 - h, x1, y1: to.y1 }
  const middle = (to.y0 + to.y1) / 2
  return { x0, y0: middle - h / 2, x1, y1: middle + h / 2 }
}
