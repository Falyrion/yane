<script setup>
// -----------------------------------------------------------------------
// WhiteboardBlockCanvas
//
// The editor-agnostic drawing surface, built on vue-konva. It knows nothing
// about TipTap, pages or disk. It takes a plain `scene` in and emits an updated
// `scene` out (scene-in / scene-out), exactly like the special-character picker
// takes nothing and emits the glyph you pick. The TipTap node view
// (EditorWhiteboardBlock.vue) is the only thing that knows where a scene is stored.
//
// Interaction model (deliberately small for the prototype):
//   - draw tools (pen / rect / ellipse / arrow): press-drag-release creates one
//     shape; the in-progress shape is mutated live on mouse move;
//   - select tool: click a shape to select it (drag to move, delete via the
//     toolbar), click empty space to deselect;
//   - text: the text tool drops a text box where you click; typing happens in an
//     HTML <textarea> overlaid on the canvas (so the caret/IME are native),
//     committed on Enter or blur (Shift+Enter for a newline, Esc cancels).
//     Double-click an existing text to re-edit it; emptied text is dropped.
//   - pan / zoom: the stage carries a view transform (x/y + scale). Pan with a
//     middle-mouse drag; zoom to the cursor with Ctrl/Cmd + wheel, clamped to
//     [MIN_SCALE, MAX_SCALE]. Shapes always store world coordinates (pointer()
//     inverts the transform) so the scene is unaffected and the view itself is
//     not persisted.
// Every mutation that should persist calls commit(), which emits update:scene.
//
// Not yet here (next steps): a Konva Transformer for resize/rotate, undo/redo,
// and pressure-smoothed strokes (perfect-freehand).
// -----------------------------------------------------------------------

import { ref, reactive, shallowRef, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { defaultFontFamily, onDefaultFontChange } from '@/shared/theme/defaultFont'
import { onThemeChange, readColorToken } from '@/shared/theme/themeTokens'
import { coerceScene } from './scene'
import { STAGE_HEIGHT } from './constants'
import WhiteboardBlockToolbar from './WhiteboardBlockToolbar.vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps({
  // The scene to render; see scene.ts. May be null/garbage, it's coerced.
  scene: { type: Object, default: null },
  // When true the canvas is view-only: no drawing, no dragging, no toolbar.
  readonly: { type: Boolean, default: false },
})

const emit = defineEmits(['update:scene'])

// ---------------------------------------------------------------------------
// Tool + style state (driven by the toolbar)
// ---------------------------------------------------------------------------

const tool = ref('pen')
const selectedId = ref(null)

// What new elements are drawn with, one set per kind of tool, each picked in that
// tool's flyout in the toolbar: the pen, the shapes (lines and arrows included) and
// text, which only has a color. A style applies to what's drawn next; elements
// already on the canvas keep theirs.
const DEFAULT_COLOR = '#e0e0e0' // grey
const toolStyles = reactive({
  pen: { color: DEFAULT_COLOR, strokeWidth: 3, lineStyle: 'solid' }, // lineStyle: 'solid' | 'dashed' | 'dotted'
  shape: { color: DEFAULT_COLOR, strokeWidth: 3, lineStyle: 'solid' },
  text: { color: DEFAULT_COLOR },
})

// The style set a tool draws with. Every tool other than the pen and text that
// draws is a shape.
function styleFor(toolName) {
  if (toolName === 'pen' || toolName === 'text') return toolStyles[toolName]
  return toolStyles.shape
}

function setToolStyle({ group, patch }) {
  Object.assign(toolStyles[group], patch)
}

// ---------------------------------------------------------------------------
// Shapes: The live, editable copy of the scene
// ---------------------------------------------------------------------------
// Deep-cloned from the incoming scene so we never mutate the prop. Later shapes
// paint on top (array order = z-order).
const shapes = ref(cloneShapes(coerceScene(props.scene).shapes))

function cloneShapes(list) {
  return list.map((s) => ({ ...s, points: Array.isArray(s.points) ? [...s.points] : undefined }))
}

// Per-block canvas setting, persisted in the scene alongside the shapes. The
// background always comes from the theme.
const showGrid = ref(coerceScene(props.scene).showGrid)

// Guard against the echo: when we commit, the parent writes the scene back as a
// prop, which would otherwise re-trigger the watcher and wipe local state
// (selection, in-flight edits). We remember what we last emitted and ignore it.
let lastEmitted = ''

function commit() {
  const next = {
    shapes: cloneShapes(shapes.value),
    showGrid: showGrid.value,
  }
  lastEmitted = JSON.stringify(next)
  emit('update:scene', next)
}

// Canvas-level setting: Persists immediately (it's not a mid-drag edit).
function setShowGrid(v) {
  showGrid.value = !!v
  commit()
}

// External scene changes (undo, note switch, initial load resolving late) reload
// the canvas, but never while actively drawing, and never for the echo of our
// own commit.
watch(
  () => props.scene,
  (s) => {
    if (isDrawing.value || editingId.value != null) return
    const incoming = JSON.stringify(coerceScene(s))
    if (incoming === lastEmitted) return
    const next = coerceScene(s)
    shapes.value = cloneShapes(next.shapes)
    showGrid.value = next.showGrid
    selectedId.value = null
  },
  { deep: true },
)

// ---------------------------------------------------------------------------
// Stage sizing: Fixed height, width follows the container
// ---------------------------------------------------------------------------
const containerRef = ref(null)
const stageWidth = ref(600)
let resizeObserver = null

function measure() {
  const w = containerRef.value?.clientWidth
  if (w && w > 0) stageWidth.value = w
}

// ---------------------------------------------------------------------------
// View transform: Pan (x/y) and zoom (scale) applied to the stage
// ---------------------------------------------------------------------------
// The scene stays in world coordinates; this is purely how the stage is framed.
// Not persisted, each time the block mounts it opens at 1:1, centered.
const scale = ref(1)
const viewX = ref(0)
const viewY = ref(0)
const MIN_SCALE = 0.25
const MAX_SCALE = 4
const ZOOM_FACTOR = 1.05 // per wheel notch

// The zoom pill (which also resets the whole view) shows only while zoomed.
const isZoomed = computed(() => scale.value !== 1)

// ---------------------------------------------------------------------------
// Backdrop: Solid background plus an optional graph-paper grid
// ---------------------------------------------------------------------------
// Both are painted on the stage container (the Konva canvas is transparent), so
// the background stays put while the grid, built from CSS gradients, tracks the
// view transform: its cell size scales with the zoom and its origin follows the
// pan, so it reads as graph paper the drawing sits on.
const GRID_CELL = 24 // world units per grid cell at 1:1

const stageStyle = computed(() => {
  const style = {
    backgroundColor: 'var(--note-whiteboard-block-background)',
  }

  if (showGrid.value) {
    const cell = GRID_CELL * scale.value
    const line = 'var(--note-whiteboard-block-grid-line-color)'
    style.backgroundImage =
      `linear-gradient(to right, ${line} 1px, transparent 1px),` +
      `linear-gradient(to bottom, ${line} 1px, transparent 1px)`
    style.backgroundSize = `${cell}px ${cell}px`
    style.backgroundPosition = `${viewX.value}px ${viewY.value}px`
  }
  
  return style
})

// Panning is a middle-mouse drag only.
const isPanning = shallowRef(false)
let panStartClient = { x: 0, y: 0 }
let panOrigin = { x: 0, y: 0 }

function startPan(nativeEvt) {
  isPanning.value = true
  panStartClient = { x: nativeEvt.clientX, y: nativeEvt.clientY }
  panOrigin = { x: viewX.value, y: viewY.value }
}

// Pan deltas are screen pixels, and the stage isn't CSS-scaled, so client-space
// deltas map 1:1 onto the stage position.
function onDocMouseMove(e) {
  if (!isPanning.value) return
  viewX.value = panOrigin.x + (e.clientX - panStartClient.x)
  viewY.value = panOrigin.y + (e.clientY - panStartClient.y)
}

function resetView() {
  scale.value = 1
  viewX.value = 0
  viewY.value = 0
}

// Ctrl/Cmd + wheel zooms toward the cursor; plain wheel is left alone so the
// document still scrolls past the block.
function onWheel(e) {
  const evt = e.evt
  if (!(evt.ctrlKey || evt.metaKey)) return
  evt.preventDefault()

  const stage = e.target.getStage()
  const screen = stage.getPointerPosition()
  if (!screen) return

  const oldScale = scale.value
  // World point currently under the cursor.
  const worldX = (screen.x - viewX.value) / oldScale
  const worldY = (screen.y - viewY.value) / oldScale

  const next = evt.deltaY > 0 ? oldScale / ZOOM_FACTOR : oldScale * ZOOM_FACTOR
  const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next))

  scale.value = newScale
  // Keep that world point pinned under the cursor after scaling.
  viewX.value = screen.x - worldX * newScale
  viewY.value = screen.y - worldY * newScale
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
const isDrawing = shallowRef(false)
let startX = 0
let startY = 0

// Eraser: while active, press-drag removes whichever shape is under the cursor.
const isErasing = shallowRef(false)
let erasedAny = false

function eraseAt(e) {
  const stage = e.target.getStage()
  if (!stage) return
  const pos = stage.getPointerPosition()
  if (!pos) return
  // Top shape under the cursor (hit-test against the hit canvas).
  const id = stage.getIntersection(pos)?.id?.()
  if (!id || !shapes.value.some((s) => s.id === id)) return
  shapes.value = shapes.value.filter((s) => s.id !== id)
  erasedAny = true
}

function newId() {
  return crypto.randomUUID()
}

// Box-anchored shapes (top-left x/y + width/height, sized by a drag box).
const BOX_SHAPES = new Set(['roundedRect', 'rect', 'triangle', 'diamond', 'hexagon', 'star'])
// The two drawn as a native v-rect; the rounded one gets round corners.
const RECT_SHAPES = new Set(['roundedRect', 'rect'])
const isRectShape = (type) => RECT_SHAPES.has(type)
// The corners of a rounded rectangle, the same as the full whiteboard's. Like a CSS
// border-radius, Konva shrinks them to half the shorter side on a small rectangle,
// so they never overlap.
const CORNER_RADIUS = 16 // world units
// Those drawn as a closed Konva.Line from computed vertices (every box shape
// except the rectangles).
const POLYGON_SHAPES = new Set(['triangle', 'diamond', 'hexagon', 'star'])
const isBoxShape = (type) => BOX_SHAPES.has(type)
const isPolygonShape = (type) => POLYGON_SHAPES.has(type)
// Two-point connectors, all drawn as a Konva.Arrow with different head options.
const LINE_SHAPES = new Set(['arrow', 'line', 'doubleArrow'])
const isLineShape = (type) => LINE_SHAPES.has(type)
// Shapes the transformer can resize/rotate (box-like + text + freehand pen).
// Connectors use endpoint handles instead.
const TRANSFORMABLE_SHAPES = new Set([
  'roundedRect',
  'rect',
  'ellipse',
  'triangle',
  'diamond',
  'hexagon',
  'star',
  'text',
  'pen',
])
const isTransformable = (type) => TRANSFORMABLE_SHAPES.has(type)

// Pointer position in world (scene) coordinates. getRelativePointerPosition
// inverts the stage's pan/zoom, so draws and hit-tests land where the cursor is
// regardless of how the view is framed.
function pointer(e) {
  return e.target.getStage().getRelativePointerPosition()
}

function onMouseDown(e) {
  const native = e.evt

  // Middle-button drag pans the view; it takes precedence and works in readonly.
  if (native && native.button === 1) {
    native.preventDefault() // no middle-click autoscroll
    startPan(native)
    return
  }

  if (props.readonly) return
  const pos = pointer(e)
  if (!pos) return

  if (tool.value === 'eraser') {
    selectedId.value = null
    isErasing.value = true
    erasedAny = false
    eraseAt(e)
    return
  }

  if (tool.value === 'text') {
    // Stop the browser from starting a selection / focusing the surrounding
    // ProseMirror document on this press, otherwise it steals focus back from
    // the editor textarea and drops a caret outside the block.
    if (native && native.cancelable) native.preventDefault()
    // Click an existing text to re-edit it; click empty space to start a new one.
    const stage = e.target.getStage()
    const targetId = e.target !== stage ? e.target.id() : null
    const existing = targetId
      ? shapes.value.find((s) => s.id === targetId && s.type === 'text')
      : null
    selectedId.value = null
    if (existing) startEdit(existing)
    else startEditNew(pos.x, pos.y)
    return
  }

  if (tool.value === 'select') {
    const stage = e.target.getStage()
    // A press on the transformer (its anchors / border) or on a connector's
    // endpoint handle drives a resize/rotate/reshape, it must not re-select.
    if (
      e.target.getParent()?.className === 'Transformer' ||
      e.target.className === 'Transformer' ||
      e.target.name() === 'endpoint-handle'
    ) {
      return
    }
    // Empty space (the stage itself) deselects; a shape selects by its id.
    selectedId.value = e.target === stage ? null : e.target.id() || null
    return
  }

  // Start a new shape of the active tool at the press point.
  startX = pos.x
  startY = pos.y
  selectedId.value = null
  isDrawing.value = true

  const style = styleFor(tool.value)
  const base = {
    id: newId(),
    x: 0,
    y: 0,
    stroke: style.color,
    strokeWidth: style.strokeWidth,
    lineStyle: style.lineStyle,
  }
  if (tool.value === 'pen') {
    shapes.value.push({ ...base, type: 'pen', points: [pos.x, pos.y] })
  } else if (isLineShape(tool.value)) {
    shapes.value.push({ ...base, type: tool.value, points: [pos.x, pos.y, pos.x, pos.y] })
  } else if (isRectShape(tool.value)) {
    shapes.value.push({ ...base, type: tool.value, x: pos.x, y: pos.y, width: 0, height: 0 })
  } else if (tool.value === 'ellipse') {
    shapes.value.push({ ...base, type: 'ellipse', x: pos.x, y: pos.y, radiusX: 0, radiusY: 0 })
  } else if (tool.value === 'triangle') {
    shapes.value.push({ ...base, type: 'triangle', x: pos.x, y: pos.y, width: 0, height: 0 })
  } else if (tool.value === 'diamond') {
    shapes.value.push({ ...base, type: 'diamond', x: pos.x, y: pos.y, width: 0, height: 0 })
  } else if (tool.value === 'hexagon') {
    shapes.value.push({ ...base, type: 'hexagon', x: pos.x, y: pos.y, width: 0, height: 0 })
  } else if (tool.value === 'star') {
    shapes.value.push({ ...base, type: 'star', x: pos.x, y: pos.y, width: 0, height: 0 })
  }
}

function onMouseMove(e) {
  if (isErasing.value) {
    eraseAt(e)
    return
  }
  if (!isDrawing.value) return
  const pos = pointer(e)
  if (!pos) return

  const shape = shapes.value[shapes.value.length - 1]
  if (!shape) return

  if (shape.type === 'pen') {
    // New array so vue-konva reliably sees the change.
    shape.points = [...shape.points, pos.x, pos.y]
  } else if (isLineShape(shape.type)) {
    shape.points = [startX, startY, pos.x, pos.y]
  } else if (isBoxShape(shape.type)) {
    // All box-anchored shapes size the same way: top-left is the min corner,
    // width/height is the absolute drag extent.
    shape.x = Math.min(startX, pos.x)
    shape.y = Math.min(startY, pos.y)
    shape.width = Math.abs(pos.x - startX)
    shape.height = Math.abs(pos.y - startY)
  } else if (shape.type === 'ellipse') {
    shape.x = (startX + pos.x) / 2
    shape.y = (startY + pos.y) / 2
    shape.radiusX = Math.abs(pos.x - startX) / 2
    shape.radiusY = Math.abs(pos.y - startY) / 2
  }
}

// Finalize on release (listened on the document so a release outside the stage
// still ends the stroke). Drops degenerate shapes (a click with no drag) so a
// stray tap doesn't leave an invisible zero-size node behind.
function onMouseUp() {
  if (isPanning.value) {
    isPanning.value = false
    return
  }
  if (isErasing.value) {
    isErasing.value = false
    if (erasedAny) commit()
    return
  }
  if (!isDrawing.value) return
  isDrawing.value = false

  const shape = shapes.value[shapes.value.length - 1]
  if (shape && isDegenerate(shape)) {
    shapes.value.pop()
  }
  commit()
}

function isDegenerate(shape) {
  if (shape.type === 'pen') return shape.points.length < 4
  if (isLineShape(shape.type)) {
    return shape.points[0] === shape.points[2] && shape.points[1] === shape.points[3]
  }
  if (isBoxShape(shape.type)) {
    return shape.width < 2 || shape.height < 2
  }
  if (shape.type === 'ellipse') return shape.radiusX < 1 || shape.radiusY < 1
  return false
}

// ---------------------------------------------------------------------------
// Select / move / delete
// ---------------------------------------------------------------------------
function onDragEnd(e, shape) {
  const node = e.target
  if (isLineShape(shape.type)) {
    // Fold the drag offset into the points and keep x/y at 0, so the endpoint
    // handles (which read points directly) stay in sync.
    const dx = node.x()
    const dy = node.y()
    shape.points = shape.points.map((v, i) => (i % 2 === 0 ? v + dx : v + dy))
    shape.x = 0
    shape.y = 0
    node.position({ x: 0, y: 0 })
    commit()
    return
  }
  shape.x = node.x()
  shape.y = node.y()
  commit()
}

// While dragging a connector's body, mirror the live offset into x/y so its
// endpoint handles follow (dragend then bakes the offset into the points).
function onConnectorDragMove(e, shape) {
  shape.x = e.target.x()
  shape.y = e.target.y()
}

function clearAll() {
  if (!shapes.value.length) return
  shapes.value = []
  selectedId.value = null
  commit()
}

// The selected shape, for the resize handles and the connector's endpoint handles.
const selectedShape = computed(() =>
  selectedId.value != null ? shapes.value.find((s) => s.id === selectedId.value) : null,
)

// ---------------------------------------------------------------------------
// Text: A Konva-Text node edited through an HTML <textarea> overlay
// ---------------------------------------------------------------------------
// Konva has no caret, so editing is delegated to a real textarea positioned over
// the canvas; on commit the string is written back to the shape. A single fixed
// font size for now (no size picker). Color reuses the shared `stroke` field.
const FONT_SIZE = 20 // world units

// A canvas can't use the theme's font variable, so its text is told what it holds, and
// drawn again when that changes or the font finishes loading.
const stageRef = ref(null)
// The selection glow and handles are drawn by Konva on a canvas, which can't use CSS
// variables, so their colours are read from the theme, and again when it changes.
const readColors = () => ({
  selection: readColorToken('--note-whiteboard-block-selection-color', '#6ea8fe'),
  handleFill: readColorToken('--note-whiteboard-block-handle-fill-color', '#1e1e1e'),
})
const colors = shallowRef(readColors())
let stopWatchingTheme = null

const fontFamily = ref(defaultFontFamily())
let stopWatchingFont

function onFontChanged() {
  fontFamily.value = defaultFontFamily()
  stageRef.value?.getNode()?.batchDraw()
}

const textareaRef = ref(null)
const editingId = ref(null) // id of the text shape currently being edited, or null
const editText = ref('')
let editIsNew = false // a brand-new text, so cancelling removes it

// Screen-space placement/appearance of the overlay, tracking the view transform
// so the textarea sits exactly where the Konva text will render.
const editorStyle = computed(() => {
  const shape = shapes.value.find((s) => s.id === editingId.value)
  if (!shape) return { display: 'none' }
  return {
    left: viewX.value + shape.x * scale.value + 'px',
    top: viewY.value + shape.y * scale.value + 'px',
    fontSize: FONT_SIZE * scale.value + 'px',
    fontFamily: 'var(--app-font-family)',
    color: shape.stroke,
  }
})

function focusEditor() {
  nextTick(() => {
    const el = textareaRef.value
    if (!el) return
    el.focus()
    el.select()
    autosizeEditor()
  })
}

// Grow the textarea to its content in both axes (it never wraps: wrap="off").
function autosizeEditor() {
  const el = textareaRef.value
  if (!el) return
  el.style.width = '0px'
  el.style.height = '0px'
  el.style.width = el.scrollWidth + 'px'
  el.style.height = el.scrollHeight + 'px'
}

function startEditNew(x, y) {
  if (editingId.value != null) commitEdit() // finish any edit already open
  const shape = {
    id: newId(),
    type: 'text',
    x,
    y,
    stroke: toolStyles.text.color,
    // Unused by text, which is drawn as fill; kept so every element has a width.
    strokeWidth: toolStyles.shape.strokeWidth,
    text: '',
    fontSize: FONT_SIZE,
  }
  shapes.value.push(shape)
  editIsNew = true
  editingId.value = shape.id
  editText.value = ''
  focusEditor()
}

function startEdit(shape) {
  if (editingId.value != null) commitEdit() // finish any edit already open
  editIsNew = false
  editingId.value = shape.id
  editText.value = shape.text
  focusEditor()
}

function commitEdit() {
  if (editingId.value == null) return
  const id = editingId.value
  const value = editText.value
  const shape = shapes.value.find((s) => s.id === id)
  editingId.value = null
  editText.value = ''
  if (!shape) return
  if (value.trim() === '') {
    // Empty text is dropped, a placed-but-unfilled box, or a cleared label.
    shapes.value = shapes.value.filter((s) => s.id !== id)
  } else {
    shape.text = value
  }
  commit()
}

function cancelEdit() {
  if (editingId.value == null) return
  const id = editingId.value
  editingId.value = null
  editText.value = ''
  // A never-committed new text disappears; an existing one keeps its old value
  // (we never mutate the shape while typing, only on commit).
  if (editIsNew) shapes.value = shapes.value.filter((s) => s.id !== id)
}

function onEditorKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    commitEdit()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    cancelEdit()
  }
}

// ---------------------------------------------------------------------------
// Konva config per shape (geometry + shared style + selection highlight)
// ---------------------------------------------------------------------------
function configFor(shape) {
  const selected = shape.id === selectedId.value
  // Transformable shapes show the transformer box and connectors show endpoint
  // handles when selected, so the soft glow is only a fallback (unused for now).
  const glow = selected && !isTransformable(shape.type) && !isLineShape(shape.type)
  const common = {
    id: shape.id,
    x: shape.x,
    y: shape.y,
    rotation: shape.rotation || 0,
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
    draggable: tool.value === 'select' && !props.readonly,
    // The glow is divided by scale so it keeps a constant on-screen size as you
    // zoom (shadow/hit widths are in world units, which the stage scales).
    shadowColor: colors.value.selection,
    shadowBlur: glow ? 12 / scale.value : 0,
    shadowOpacity: glow ? 0.9 : 0,
    // Make thin strokes easy to click in select mode.
    hitStrokeWidth: Math.max(shape.strokeWidth, 12 / scale.value),
    // Dashed / dotted stroke (solid adds nothing). Scaled to the stroke width so
    // the pattern looks consistent at any thickness.
    ...dashFor(shape),
  }

  if (shape.type === 'text') {
    // Text is painted as fill (not a glyph outline), so it skips the shared
    // stroke/width in `common`. Hidden while its overlay editor is open.
    return {
      id: shape.id,
      x: shape.x,
      y: shape.y,
      rotation: shape.rotation || 0,
      text: shape.text,
      fontSize: shape.fontSize,
      fontFamily: fontFamily.value,
      fill: shape.stroke,
      draggable: tool.value === 'select' && !props.readonly,
      shadowColor: colors.value.selection,
      shadowBlur: glow ? 12 / scale.value : 0,
      shadowOpacity: glow ? 0.9 : 0,
      visible: shape.id !== editingId.value,
    }
  }
  if (shape.type === 'pen') {
    return { ...common, points: shape.points, lineCap: 'round', lineJoin: 'round', tension: 0.3 }
  }
  if (isLineShape(shape.type)) {
    // All three are a Konva.Arrow; the heads differ: 'line' has none, 'arrow'
    // one at the end, 'doubleArrow' one at each end.
    return {
      ...common,
      points: shape.points,
      fill: shape.stroke,
      pointerLength: 10,
      pointerWidth: 10,
      lineCap: 'round',
      pointerAtBeginning: shape.type === 'doubleArrow',
      pointerAtEnding: shape.type !== 'line',
    }
  }
  // Closed shapes get a fully transparent fill: invisible on screen, but it
  // makes the whole interior part of Konva's hit area so the shape can be
  // clicked/selected/dragged from the middle, not only on its 1px stroke.
  if (isRectShape(shape.type)) {
    return {
      ...common,
      width: shape.width,
      height: shape.height,
      cornerRadius: shape.type === 'roundedRect' ? CORNER_RADIUS : 0,
      fill: 'rgba(0,0,0,0.01)',
    }
  }
  if (isPolygonShape(shape.type)) {
    // Rendered as a closed Konva Line: x/y positions the node and the points
    // are relative to it, so dragging moves the whole polygon like any shape.
    return {
      ...common,
      points: polygonPoints(shape),
      closed: true,
      lineJoin: 'round',
      fill: 'rgba(0,0,0,0.01)',
    }
  }
  // ellipse
  return { ...common, radiusX: shape.radiusX, radiusY: shape.radiusY, fill: 'rgba(0,0,0,0.01)' }
}

// Konva dash config for a shape's line style. Dotted uses near-zero dashes with
// round caps so each renders as a dot; lengths scale with the stroke width.
function dashFor(shape) {
  const sw = shape.strokeWidth
  if (shape.lineStyle === 'dashed') return { dash: [sw * 3, sw * 3] }
  if (shape.lineStyle === 'dotted') return { dash: [0.01, sw * 2], lineCap: 'round' }
  return {}
}

// Vertices (relative to the shape's x/y top-left) for the box-inscribed polygons.
function polygonPoints(shape) {
  const w = shape.width
  const h = shape.height
  if (shape.type === 'triangle') {
    // Apex at top-center, base along the bottom edge.
    return [w / 2, 0, w, h, 0, h]
  }
  if (shape.type === 'diamond') {
    // Vertices at the midpoint of each side.
    return [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2]
  }
  if (shape.type === 'hexagon') {
    // Flat-topped hexagon: top/bottom edges span the middle half of the box,
    // left/right points at mid-height.
    return [w * 0.25, 0, w * 0.75, 0, w, h / 2, w * 0.75, h, w * 0.25, h, 0, h / 2]
  }
  // star: 5 outer points on the box ellipse, 5 inner points at 0.4 of it.
  return starPoints(w, h)
}

// A 5-pointed star filling the box: outer points ride the box's half-extents,
// inner points sit at 40% of them; the first point is top-center.
function starPoints(w, h) {
  const cx = w / 2
  const cy = h / 2
  const innerRatio = 0.4
  const points = []
  for (let i = 0; i < 5; i++) {
    const outer = -Math.PI / 2 + (i * 2 * Math.PI) / 5
    points.push(cx + cx * Math.cos(outer), cy + cy * Math.sin(outer))
    const inner = outer + Math.PI / 5
    points.push(cx + cx * innerRatio * Math.cos(inner), cy + cy * innerRatio * Math.sin(inner))
  }
  return points
}

// ---------------------------------------------------------------------------
// Transformer: Resize + rotate handles for the selected (box-like) shape
// ---------------------------------------------------------------------------
const transformerRef = ref(null)

const transformerConfig = computed(() => {
  // Text resizes proportionally (one font size); other shapes free-scale.
  const isText = selectedShape.value?.type === 'text'
  return {
    rotationSnaps: [0, 90, 180, 270],
    rotateAnchorOffset: 24,
    anchorSize: 9,
    borderStroke: colors.value.selection,
    anchorStroke: colors.value.selection,
    anchorFill: colors.value.handleFill,
    keepRatio: isText,
    flipEnabled: false,
    ignoreStroke: true,
    enabledAnchors: isText
      ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
      : [
          'top-left', 'top-center', 'top-right',
          'middle-left', 'middle-right',
          'bottom-left', 'bottom-center', 'bottom-right',
        ],
    boundBoxFunc: (oldBox, newBox) => (newBox.width < 8 || newBox.height < 8 ? oldBox : newBox),
  }
})

// Attach the transformer to the selected node (or detach) whenever the
// selection, active tool or text-edit state changes.
function syncTransformer() {
  nextTick(() => {
    const tr = transformerRef.value?.getNode?.()
    if (!tr) return
    const shape = selectedShape.value
    const attach =
      shape &&
      tool.value === 'select' &&
      !props.readonly &&
      editingId.value == null &&
      isTransformable(shape.type)
    const node = attach ? tr.getStage()?.findOne('#' + shape.id) : null
    tr.nodes(node ? [node] : [])
  })
}
watch([selectedId, tool, editingId], syncTransformer)

// Bake the transformer's scale/rotation into the shape, then reset the node's
// scale so the stored geometry stays normalized (mirrors dragend baking x/y).
function onTransformEnd(e, shape) {
  const node = e.target
  if (shape.type === 'pen') {
    // Freehand: bake the node's full transform into every point, then reset the
    // node to identity so the stored points stay absolute.
    const t = node.getTransform().copy()
    const src = shape.points
    const out = new Array(src.length)
    for (let i = 0; i < src.length; i += 2) {
      const p = t.point({ x: src[i], y: src[i + 1] })
      out[i] = p.x
      out[i + 1] = p.y
    }
    shape.points = out
    shape.x = 0
    shape.y = 0
    shape.rotation = 0
    node.scaleX(1)
    node.scaleY(1)
    node.rotation(0)
    node.position({ x: 0, y: 0 })
    commit()
    nextTick(() => transformerRef.value?.getNode?.()?.forceUpdate())
    return
  }
  const sx = Math.abs(node.scaleX())
  const sy = Math.abs(node.scaleY())
  if (isRectShape(shape.type) || isPolygonShape(shape.type)) {
    shape.width = Math.max(2, shape.width * sx)
    shape.height = Math.max(2, shape.height * sy)
  } else if (shape.type === 'ellipse') {
    shape.radiusX = Math.max(1, shape.radiusX * sx)
    shape.radiusY = Math.max(1, shape.radiusY * sy)
  } else if (shape.type === 'text') {
    shape.fontSize = Math.max(6, shape.fontSize * sx)
  }
  shape.x = node.x()
  shape.y = node.y()
  shape.rotation = node.rotation()
  node.scaleX(1)
  node.scaleY(1)
  commit()
  // Re-fit the transformer box to the baked geometry.
  nextTick(() => transformerRef.value?.getNode?.()?.forceUpdate())
}

// ---------------------------------------------------------------------------
// Endpoint handles: Drag the two ends of a selected connector (line/arrow)
// ---------------------------------------------------------------------------
const selectedConnector = computed(() => {
  const s = selectedShape.value
  return s &&
    isLineShape(s.type) &&
    tool.value === 'select' &&
    !props.readonly &&
    editingId.value == null
    ? s
    : null
})

// A small circle at one end (start = points[0,1], end = points[2,3]); kept a
// constant on-screen size by dividing radius/stroke by the view scale.
function endpointConfig(shape, which) {
  const i = which === 'start' ? 0 : 2
  return {
    name: 'endpoint-handle',
    x: shape.x + shape.points[i],
    y: shape.y + shape.points[i + 1],
    radius: 6 / scale.value,
    fill: colors.value.handleFill,
    stroke: colors.value.selection,
    strokeWidth: 2 / scale.value,
    draggable: true,
  }
}

function onEndpointDragMove(e, shape, which) {
  const node = e.target
  const i = which === 'start' ? 0 : 2
  const pts = shape.points.slice()
  pts[i] = node.x() - shape.x
  pts[i + 1] = node.y() - shape.y
  shape.points = pts
}

function onEndpointDragEnd() {
  commit()
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
onMounted(() => {
  measure()
  resizeObserver = new ResizeObserver(measure)
  if (containerRef.value) resizeObserver.observe(containerRef.value)
  document.addEventListener('mouseup', onMouseUp)
  document.addEventListener('mousemove', onDocMouseMove)
  stopWatchingFont = onDefaultFontChange(onFontChanged)
  stopWatchingTheme = onThemeChange(() => { colors.value = readColors() })
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  stopWatchingFont?.()
  stopWatchingTheme?.()
  document.removeEventListener('mouseup', onMouseUp)
  document.removeEventListener('mousemove', onDocMouseMove)
})
</script>

<template>
  <div class="wb">
    <div
      ref="containerRef"
      class="wb__stage"
      :class="{ 'is-select': tool === 'select', 'is-panning': isPanning }"
      :style="stageStyle"
    >
      <v-stage
        ref="stageRef"
        :config="{
          width: stageWidth,
          height: STAGE_HEIGHT,
          x: viewX,
          y: viewY,
          scaleX: scale,
          scaleY: scale,
        }"
        @mousedown="onMouseDown"
        @mousemove="onMouseMove"
        @wheel="onWheel"
        @touchstart="onMouseDown"
        @touchmove="onMouseMove"
      >
        <v-layer>
          <template v-for="shape in shapes" :key="shape.id">
            <v-line
              v-if="shape.type === 'pen' || isPolygonShape(shape.type)"
              :config="configFor(shape)"
              @dragend="onDragEnd($event, shape)"
              @transformend="onTransformEnd($event, shape)"
            />
            <v-arrow
              v-else-if="isLineShape(shape.type)"
              :config="configFor(shape)"
              @dragmove="onConnectorDragMove($event, shape)"
              @dragend="onDragEnd($event, shape)"
            />
            <v-rect
              v-else-if="isRectShape(shape.type)"
              :config="configFor(shape)"
              @dragend="onDragEnd($event, shape)"
              @transformend="onTransformEnd($event, shape)"
            />
            <v-text
              v-else-if="shape.type === 'text'"
              :config="configFor(shape)"
              @dragend="onDragEnd($event, shape)"
              @transformend="onTransformEnd($event, shape)"
              @dblclick="startEdit(shape)"
            />
            <v-ellipse
              v-else
              :config="configFor(shape)"
              @dragend="onDragEnd($event, shape)"
              @transformend="onTransformEnd($event, shape)"
            />
          </template>
          <v-transformer ref="transformerRef" :config="transformerConfig" />

          <!-- Endpoint handles for a selected connector (line / arrow). -->
          <template v-if="selectedConnector">
            <v-circle
              :config="endpointConfig(selectedConnector, 'start')"
              @dragmove="onEndpointDragMove($event, selectedConnector, 'start')"
              @dragend="onEndpointDragEnd"
            />
            <v-circle
              :config="endpointConfig(selectedConnector, 'end')"
              @dragmove="onEndpointDragMove($event, selectedConnector, 'end')"
              @dragend="onEndpointDragEnd"
            />
          </template>
        </v-layer>
      </v-stage>

      <!-- Inline text editor: a transparent textarea placed over the Konva text. -->
      <textarea
        v-if="editingId != null"
        ref="textareaRef"
        v-model="editText"
        class="wb__text-editor"
        :style="editorStyle"
        wrap="off"
        spellcheck="false"
        @input="autosizeEditor"
        @keydown="onEditorKeydown"
        @blur="commitEdit"
        @mousedown.stop
      />
    </div>

    <!-- Hint on an empty sketch, so the blank frame reads as a place to draw.
         Gone with the first shape; it never takes the pointer. -->
    <p v-if="!readonly && shapes.length === 0 && editingId == null" class="wb__empty">
      {{ t('editorNote.sketch.emptyHint') }}
    </p>

    <!-- Zoom readout; appears only while zoomed (≠100%), click resets the view. -->
    <button
      v-if="isZoomed"
      type="button"
      class="wb__zoom"
      :title="t('editorNote.sketch.resetView')"
      @mousedown.stop
      @click="resetView"
    >
      {{ Math.round(scale * 100) }}%
    </button>

    <WhiteboardBlockToolbar
      v-if="!readonly"
      class="wb__toolbar"
      :tool="tool"
      :styles="toolStyles"
      :show-grid="showGrid"
      @update:tool="tool = $event"
      @update:style="setToolStyle"
      @update:show-grid="setShowGrid"
      @clear="clearAll"
    />
  </div>
</template>

<style scoped>
.wb {
  position: relative;
  border: var(--note-framed-block-border);
  border-radius: var(--note-block-radius);
  overflow: hidden;
  background: var(--note-whiteboard-block-background);
}

.wb__stage {
  position: relative;
  /* Background color and the optional grid come from stageStyle (bound inline),
     since the grid depends on the per-block setting and the live view transform. */
  cursor: crosshair;
}

/* Inline text editor: transparent and chromeless so it reads as editing the
   text in place. Positioned/scaled to match the Konva text via editorStyle. */
.wb__text-editor {
  position: absolute;
  z-index: 3;
  margin: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  resize: none;
  overflow: hidden;
  white-space: pre;
  line-height: 1;
  min-width: 1px;
}

.wb__stage.is-select {
  cursor: default;
}

/* While a middle-drag pan is in progress. */
.wb__stage.is-panning {
  cursor: grabbing;
}

/* Empty-sketch hint, centred in the frame, on a small menu-surface label so it
   stands out from the drawing surface. */
.wb__empty {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 1;
  margin: 0;
  padding: 6px 12px;
  border-radius: var(--radius-full);
  background: var(--note-whiteboard-block-empty-label-background);
  color: var(--note-whiteboard-block-empty-label-text-color);
  font-size: var(--font-size-sm);
  white-space: nowrap;
  transform: translate(-50%, -50%);
  pointer-events: none;
  user-select: none;
}

/* The toolbar floats over the canvas, pinned to the bottom center. It stays
   hidden until the pointer is over the canvas (or something inside it holds
   focus, e.g. an open flyout), so it doesn't cover the drawing when unused. */
.wb__toolbar {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  z-index: 2;
  opacity: 0;
  pointer-events: none;
  transition-property: opacity;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.wb:hover .wb__toolbar,
.wb:focus-within .wb__toolbar {
  opacity: 1;
  pointer-events: auto;
}

/* Zoom readout / reset, top-right of the canvas. */
.wb__zoom {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 2;
  min-width: 46px;
  padding: 4px 8px;
  font-size: var(--font-size-xs);
  font-variant-numeric: tabular-nums;
  color: var(--control-icon-color);
  background: var(--note-whiteboard-block-background);
  border: 1px solid var(--control-border-color);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition-property: color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.wb__zoom:hover {
  color: var(--control-text-color-hover);
}
</style>
