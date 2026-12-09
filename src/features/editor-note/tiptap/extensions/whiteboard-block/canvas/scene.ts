// -----------------------------------------------------------------------
// Whiteboard scene model
//
// A scene is the editor-agnostic data a whiteboard holds: a flat, ordered list
// of shapes (later shapes paint on top). It is plain JSON (no Konva objects,
// no class instances) so it round-trips through the TipTap document and (in a
// later step) to a file on disk without any special serialization.
//
// Every shape carries an `x`/`y` offset that the Konva node is positioned by,
// so "move" is uniform across shape types: dragging bakes the node's final
// position back into x/y regardless of whether the shape is a stroke, a box or
// an ellipse. Freehand/arrow `points` are absolute (in scene coordinates) and
// x/y stays 0 until the shape is dragged.
// -----------------------------------------------------------------------

// The stroke style, shared by every stroked shape (text ignores it).
export type LineStyle = 'solid' | 'dashed' | 'dotted'

// Discriminated by `type`. Common fields live on ShapeBase; each variant adds
// the geometry Konva needs to draw it.
interface ShapeBase {
  id: string
  x: number
  y: number
  stroke: string
  strokeWidth: number
  // Optional so older scenes (and text) default to solid.
  lineStyle?: LineStyle
  // Rotation in degrees, baked in by the transformer; absent means 0.
  rotation?: number
}

// Freehand stroke: a polyline of absolute [x0, y0, x1, y1, etc.] points.
export interface PenShape extends ShapeBase {
  type: 'pen'
  points: number[]
}

// Straight arrow from points[0,1] to points[2,3] (absolute).
export interface ArrowShape extends ShapeBase {
  type: 'arrow'
  points: number[]
}

// Plain straight line, an arrow with no heads; points[0,1]→[2,3] (absolute).
export interface LineShape extends ShapeBase {
  type: 'line'
  points: number[]
}

// Arrow with a head on both ends; points[0,1]→[2,3] (absolute).
export interface DoubleArrowShape extends ShapeBase {
  type: 'doubleArrow'
  points: number[]
}

// Axis-aligned rectangle; x/y is its top-left corner.
export interface RectShape extends ShapeBase {
  type: 'rect'
  width: number
  height: number
}

// The same rectangle with rounded corners (a fixed radius, see the canvas).
export interface RoundedRectShape extends ShapeBase {
  type: 'roundedRect'
  width: number
  height: number
}

// Ellipse; x/y is its center.
export interface EllipseShape extends ShapeBase {
  type: 'ellipse'
  radiusX: number
  radiusY: number
}

// Triangle inscribed in an axis-aligned bounding box; x/y is its top-left
// corner (apex at top-center, base along the bottom). Drawn as a closed polygon.
export interface TriangleShape extends ShapeBase {
  type: 'triangle'
  width: number
  height: number
}

// Diamond (rhombus) inscribed in an axis-aligned bounding box; x/y is its
// top-left corner (vertices at the midpoints of each side). Drawn as a polygon.
export interface DiamondShape extends ShapeBase {
  type: 'diamond'
  width: number
  height: number
}

// Regular hexagon (flat-topped) inscribed in an axis-aligned box; x/y is its
// top-left corner. Drawn as a closed polygon.
export interface HexagonShape extends ShapeBase {
  type: 'hexagon'
  width: number
  height: number
}

// Five-pointed star inscribed in an axis-aligned box; x/y is its top-left
// corner. Drawn as a closed polygon.
export interface StarShape extends ShapeBase {
  type: 'star'
  width: number
  height: number
}

// A text label; x/y is its top-left. The color reuses the shared `stroke` field
// (text is painted as fill), and `strokeWidth` is unused. `text` may hold
// newlines; the canvas edits it through an HTML <textarea> overlay.
export interface TextShape extends ShapeBase {
  type: 'text'
  text: string
  fontSize: number
}

export type Shape =
  | PenShape
  | ArrowShape
  | LineShape
  | DoubleArrowShape
  | RectShape
  | RoundedRectShape
  | EllipseShape
  | TriangleShape
  | DiamondShape
  | HexagonShape
  | StarShape
  | TextShape

// The tools the toolbar can select. 'select' moves / picks existing shapes and
// 'eraser' deletes shapes under the cursor; neither draws. The rest create a
// shape. (Panning is a middle-drag, not a tool.)
export type Tool =
  | 'select'
  | 'eraser'
  | 'pen'
  | 'roundedRect'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'star'
  | 'arrow'
  | 'line'
  | 'doubleArrow'
  | 'text'

export interface Scene {
  shapes: Shape[]
  // Per-block canvas setting. Optional so older scenes (saved before it existed)
  // default to the grid-off look. The background always comes from the theme;
  // a `background` left on older scenes is dropped here.
  showGrid?: boolean
}

// A fresh, empty scene: the attribute value a newly inserted block starts with.
export function createEmptyScene(): Scene {
  return { shapes: [], showGrid: false }
}

// Coerce whatever came off the node attribute (or disk) into a well-formed
// Scene. Anything missing or malformed collapses to safe defaults, so a bad
// value opens a blank canvas rather than throwing inside the node view.
export function coerceScene(raw: unknown): Scene {
  if (!raw || typeof raw !== 'object') return createEmptyScene()
  const obj = raw as { shapes?: unknown; showGrid?: unknown }
  return {
    shapes: Array.isArray(obj.shapes) ? obj.shapes.filter(isShape) : [],
    showGrid: obj.showGrid === true,
  }
}

function isShape(value: unknown): value is Shape {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  if (typeof v.id !== 'string' || typeof v.x !== 'number' || typeof v.y !== 'number') {
    return false
  }
  // Text additionally needs its string; the rest are discriminated by type alone.
  if (v.type === 'text') return typeof v.text === 'string'
  return (
    v.type === 'pen' ||
    v.type === 'arrow' ||
    v.type === 'line' ||
    v.type === 'doubleArrow' ||
    v.type === 'roundedRect' ||
    v.type === 'rect' ||
    v.type === 'ellipse' ||
    v.type === 'triangle' ||
    v.type === 'diamond' ||
    v.type === 'hexagon' ||
    v.type === 'star'
  )
}
