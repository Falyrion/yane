<script setup lang="ts">

import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import BoardToolbar from '@/features/editor-whiteboard/components/BoardToolbar.vue'
import SelectionMenu from '@/features/editor-whiteboard/components/SelectionMenu.vue'
import ToolIcon from '@/features/editor-whiteboard/components/ToolIcon.vue'
import { saveImage } from '@/features/media'
import { useFilesStore } from '@/features/pages'
import { isPageReference, pageReferenceTarget } from '@/features/editor-whiteboard/items/pageReference'
import { itemBounds } from '@/features/editor-whiteboard/items/registry'
import { SHAPE_FONT_WEIGHT, SHAPE_TEXT_LINE_HEIGHT, shapeTextArea, shapeTextColor, shapeTextLines } from '@/features/editor-whiteboard/items/shapes'
import { STICKY_NOTE_CONTACT_SHADOW_BLUR, STICKY_NOTE_CONTACT_SHADOW_OFFSET, STICKY_NOTE_CORNER, STICKY_NOTE_FONT_WEIGHT, STICKY_NOTE_LINE_HEIGHT, STICKY_NOTE_PADDING, STICKY_NOTE_SHADOW_BLUR, STICKY_NOTE_SHADOW_OFFSET, STICKY_NOTE_TEXT_COLOR, stickyNoteHeight } from '@/features/editor-whiteboard/items/stickyNote'
import { refreshBoardFont, TEXT_LINE_HEIGHT } from '@/features/editor-whiteboard/items/text'
import { centredCamera, fitBox, panBy, screenToWorld, zoomAt, zoomStep } from '@/features/editor-whiteboard/model/camera'
import { BoardImages } from '@/features/editor-whiteboard/renderer/boardImages'
import { onDefaultFontChange } from '@/shared/theme/defaultFont'
import { ClickSpark } from '@/shared/ui/click-spark'
import type { ClickSparkHandle } from '@/shared/ui/click-spark'
import { PinchGesture } from '@/shared/pinchGesture'
import { onThemeChange } from '@/shared/theme/themeTokens'
import { GifPlayer } from '@/features/editor-whiteboard/renderer/gifPlayer'
import { gifLoader, imageFileSize, imageLoader, isGifSrc } from '@/features/editor-whiteboard/renderer/loadImage'
import { BoardOverlay } from '@/features/editor-whiteboard/renderer/overlay'
import { SelectionHandles } from '@/features/editor-whiteboard/renderer/selectionHandles'
import { TileRenderer } from '@/features/editor-whiteboard/renderer/tileRenderer'
import { readBoardTheme } from '@/features/editor-whiteboard/renderer/boardTheme'
import type { BoardTheme } from '@/features/editor-whiteboard/renderer/boardTheme'
import { BoardSession } from '@/features/editor-whiteboard/tools/boardSession'
import { placeImages } from '@/features/editor-whiteboard/tools/placeImages'
import { commandFor } from '@/features/editor-whiteboard/tools/shortcuts'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import type { Board } from '@/features/editor-whiteboard/model/board'
import type { Camera } from '@/features/editor-whiteboard/model/camera'
import type { Box } from '@/features/editor-whiteboard/model/geometry'
import type { Backdrop, BoardRenderer } from '@/features/editor-whiteboard/renderer/types'
import type { PointerInput, ToolName } from '@/features/editor-whiteboard/tools/boardSession'
import type { BoardCommand } from '@/features/editor-whiteboard/tools/shortcuts'
import type { PageNode, PageType } from '@/features/pages'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// The board on screen. Three layers sit on top of each other: the tiled board, an
// overlay canvas for what's moving, and the selection handles. This component owns
// them and the camera, and turns DOM input into calls on the BoardSession, which is
// where everything about editing lives. It's created once per opened board.

const props = defineProps<{
  board: Board
  pageUuid: string
  // The saved view, or null to show the whole board.
  initialCamera: Camera | null
  // An item to show and select instead of that view.
  initialItem?: BoardItem | null
}>()

const emit = defineEmits<{
  // The first view is fully drawn, so the loading overlay can lift.
  settled: []
  'update:camera': [camera: Camera]
  openPage: [uuid: string]
}>()

const WHEEL_ZOOM_SPEED = 0.002
const PINCH_ZOOM_SPEED = 0.01 // pinches report much smaller steps than a mouse wheel
const PINCH_STEP_LIMIT = 50
const LINE_HEIGHT_PX = 16
// Marks the system clipboard as holding this board's selection, so a paste can tell
// that from an image copied elsewhere since.
const BOARD_ITEMS_TYPE = 'application/x-notes-board-items'

const host = ref<HTMLElement | null>(null)
const textarea = ref<HTMLTextAreaElement | null>(null)
const panning = ref(false)
const pinching = ref(false) // two fingers are zooming the view
const spaceHeld = ref(false)
const camera = shallowRef<Camera>({ x: 0, y: 0, zoom: 1 })
const uiRevision = ref(0) // the session lives outside Vue, so this says when it changed
const busy = ref(false) // session.busy, kept here for Vue, as a press can end without a change
const viewSize = ref({ width: 0, height: 0 })
const editText = ref('')

let renderer: BoardRenderer | null = null
let overlay: BoardOverlay | null = null
let handles: SelectionHandles | null = null
let hasCamera = false
let lastPointer = { x: 0, y: 0 }
let pointerOver = false
let stopWatchingBoard: (() => void) | undefined
let resizeObserver: ResizeObserver | undefined
let stopWatchingTheme: (() => void) | undefined
// The colours the canvases draw with, read from the theme's tokens (see boardTheme.ts).
let theme: BoardTheme = readBoardTheme()
let stopWatchingFont: (() => void) | undefined

const session = new BoardSession(props.board, {
  zoom: () => camera.value.zoom,
  invalidate: (changed) => renderer?.invalidate(changed),
  requestOverlay: () => overlay?.request(),
  drawOverlayNow: () => overlay?.drawNow(),
  whenDrawn: () => renderer?.whenSettled() ?? Promise.resolve(),
  uiChanged() {
    uiRevision.value++
    syncBusy()
    syncHandles()
  },
  handlesChanged() {
    syncBusy()
    syncHandles()
  },
  emptyClicked(screenX, screenY) {
    sparks.value?.spark(screenX, screenY)
  },
})

// The hint in a selected shape without text follows the app's language.
watch(() => t('editorWhiteboard.canvas.addText'), (label) => {
  session.addTextLabel = label
  overlay?.request()
}, { immediate: true })

// Sparks where the Select tool clicks on empty space, in the theme's spark colour.
const sparks = ref<ClickSparkHandle | null>(null)
const sparkColor = ref(theme.clickSpark)

function syncBusy() {
  busy.value = session.busy
}

const images = new BoardImages(imageLoader(), onImagesLoaded)

// The tiles those images are on were drawn without them.
function onImagesLoaded(srcs: Set<string>) {
  const changed: Box[] = []
  for (const item of props.board.scene.items as BoardItem[]) {
    if (item?.type !== 'image' || !srcs.has(item.src as string)) continue
    const bounds = itemBounds(item)
    if (bounds) changed.push(bounds)
  }
  if (changed.length > 0) renderer?.invalidate(changed)
  overlay?.request()
}

// -----------------------------------------------------------------------
// Animated GIFs: the biggest ones on screen play (see GifPlayer)
// -----------------------------------------------------------------------

const GIF_MIN_PX = 24 // smaller than this on screen, a GIF isn't worth playing

const gifs = new GifPlayer(gifLoader(), onGifFrames)
let gifAreas = new Map<string, Box[]>() // where each GIF on screen is, by file
let gifCheckFrame = 0

// Draws what images show: a GIF's current frame while it plays, else the still.
const boardImages = {
  get: (src: string, pixelWidth: number) => gifs.frame(src) ?? images.get(src, pixelWidth),
}

// Finds the GIFs on screen once the view or the board has settled for this frame, and
// has the biggest play.
function checkGifs() {
  if (gifCheckFrame) return
  gifCheckFrame = requestAnimationFrame(() => {
    gifCheckFrame = 0
    const el = host.value
    if (!el) return
    const { zoom } = camera.value
    const topLeft = screenToWorld(camera.value, 0, 0)
    const bottomRight = screenToWorld(camera.value, el.clientWidth, el.clientHeight)
    const view = { x0: topLeft.x, y0: topLeft.y, x1: bottomRight.x, y1: bottomRight.y }

    const areas = new Map<string, Box[]>()
    const sizes = new Map<string, number>()
    for (const item of props.board.itemsIn(view) as BoardItem[]) {
      if (item?.type !== 'image' || typeof item.src !== 'string' || !isGifSrc(item.src)) continue
      if (Math.min(item.w, item.h) * zoom < GIF_MIN_PX) continue
      const bounds = itemBounds(item)
      if (!bounds) continue
      areas.set(item.src, [...(areas.get(item.src) ?? []), bounds])
      sizes.set(item.src, Math.max(sizes.get(item.src) ?? 0, item.w * item.h))
    }
    gifAreas = areas
    gifs.show([...sizes.keys()].sort((a, b) => sizes.get(b)! - sizes.get(a)!))
  })
}

function onGifFrames(srcs: Set<string>) {
  const changed: Box[] = []
  for (const src of srcs) changed.push(...(gifAreas.get(src) ?? []))
  renderer?.repaint(changed)
  // An image being moved is drawn on the overlay instead.
  if (session.hidden.size > 0) overlay?.request()
}

// What links to pages show, from the index. A map, since a tile looks up every link on
// it and a workspace can hold a lot of pages.
const filesStore = useFilesStore()
const pageIndex = computed(() => {
  const index = new Map<string, { title: string, icon?: string }>()
  const walk = (nodes: PageNode[]) => {
    for (const node of nodes) {
      index.set(node.uuid, { title: node.title || t('common.untitled'), icon: node.icon })
      if (node.children) walk(node.children)
    }
  }
  walk(filesStore.pages)
  return index
})

// The tiles those links are on hold what they showed when they were drawn.
function redrawPageReferences() {
  const changed: Box[] = []
  for (const item of props.board.scene.items as BoardItem[]) {
    if (!item || !isPageReference(item)) continue
    const bounds = itemBounds(item)
    if (bounds) changed.push(bounds)
  }
  if (changed.length > 0) renderer?.invalidate(changed)
  overlay?.request()
  uiRevision.value++ // the cursor depends on it too
}

watch(pageIndex, redrawPageReferences)

// The tiles with text on them hold it in the font it was drawn in.
function onFontChanged() {
  refreshBoardFont()
  const changed: Box[] = []
  for (const item of props.board.scene.items as BoardItem[]) {
    if (item?.type !== 'text' && item?.type !== 'stickyNote' && item?.type !== 'pageReference') continue
    const bounds = itemBounds(item)
    if (bounds) changed.push(bounds)
  }
  if (changed.length > 0) renderer?.invalidate(changed)
  overlay?.request()
}

function syncHandles() {
  handles?.show(session.handleTarget())
}

function setCamera(next: Camera) {
  camera.value = next
  renderer?.setCamera(next)
  overlay?.setCamera(next)
  handles?.setCamera(next)
  checkGifs()
  emit('update:camera', next)
}

// Shows the whole board, or the origin if there's nothing on it.
function fittedCamera(el: HTMLElement): Camera {
  const extent = props.board.extent()
  return extent ? fitBox(extent, el.clientWidth, el.clientHeight) : centredCamera(el.clientWidth, el.clientHeight)
}

// Shows an item in the middle, no larger than at 100%.
function itemCamera(item: BoardItem, el: HTMLElement): Camera | null {
  const bounds = itemBounds(item)
  return bounds && fitBox(bounds, el.clientWidth, el.clientHeight)
}

function showItem(item: BoardItem) {
  const next = host.value && itemCamera(item, host.value)
  if (!next) return
  setCamera(next)
  if (session.toolName !== 'select') session.setTool('select')
  session.setSelection([item.id])
}

function fit() {
  if (host.value) setCamera(fittedCamera(host.value))
}

// Keeps the middle of the view in place.
function zoomTo(zoom: number) {
  const el = host.value
  if (!el) return
  setCamera(zoomAt(camera.value, el.clientWidth / 2, el.clientHeight / 2, zoom / camera.value.zoom))
}

// The board always uses the theme's background; a light board comes from a light theme.
function backgroundColor(): string {
  return theme.background
}

function currentBackdrop(): Backdrop {
  return { color: backgroundColor(), gridColor: props.board.scene.settings.showGrid ? theme.gridDot : null }
}

// Reads the theme's colours again and draws everything with them.
function applyTheme() {
  theme = readBoardTheme()
  sparkColor.value = theme.clickSpark
  handles?.setColors(theme)
  renderer?.setBackdrop(currentBackdrop())
  renderer?.restyle()
  overlay?.request()
}

function resize() {
  const el = host.value
  if (!el || !renderer) return
  // The first camera needs the view's size, so it's set on the first real resize.
  if (!hasCamera && el.clientWidth > 0) {
    hasCamera = true
    camera.value = (props.initialItem && itemCamera(props.initialItem, el)) ?? props.initialCamera ?? fittedCamera(el)
    renderer.setCamera(camera.value)
    overlay?.setCamera(camera.value)
    handles?.setCamera(camera.value)
  }
  viewSize.value = { width: el.clientWidth, height: el.clientHeight }
  const dpr = window.devicePixelRatio || 1
  renderer.setViewport(el.clientWidth, el.clientHeight, dpr)
  overlay?.setViewport(el.clientWidth, el.clientHeight, dpr)
  handles?.setViewport(el.clientWidth, el.clientHeight)
  checkGifs()
}

// -----------------------------------------------------------------------
// What the UI around the board shows
// -----------------------------------------------------------------------

const toolbarState = computed(() => {
  void uiRevision.value
  const { settings } = props.board.scene
  return {
    tool: session.toolName,
    showGrid: settings.showGrid === true,
    snapToGrid: settings.snapToGrid === true,
    canUndo: props.board.canUndo,
    canRedo: props.board.canRedo,
    penColor: session.styles.pen.stroke,
    highlighterColor: session.styles.highlighter.stroke,
    stickyNoteColor: session.stickyNoteToolColor(),
  }
})

const styleSettings = computed(() => {
  void uiRevision.value
  return session.styleSettings()
})

const cursorClass = computed(() => {
  void uiRevision.value
  const tool = session.toolName
  if (tool === 'select') {
    if (session.onOuterDot) return 'board-canvas--draw'
    const reference = session.hoveredPageReference
    return reference && pageIndex.value.has(pageReferenceTarget(reference)) ? 'board-canvas--link' : ''
  }
  return tool === 'text' ? 'board-canvas--text' : 'board-canvas--draw'
})

const textEdit = computed(() => {
  void uiRevision.value
  return session.textEdit
})

// Where the selection is on screen, for the popup beside it. Null hides the popup: with
// nothing selected, while the selection is being pressed, moved, resized or written in,
// while the view is being pinched, and while it's out of view.
const selectionMenuAnchor = computed(() => {
  void uiRevision.value
  if (session.toolName !== 'select' || session.selection.size === 0 || busy.value || pinching.value) return null
  const bounds = session.selectionBounds()
  if (!bounds) return null
  const { x, y, zoom } = camera.value
  const box = {
    x0: (bounds.x0 - x) * zoom,
    y0: (bounds.y0 - y) * zoom,
    x1: (bounds.x1 - x) * zoom,
    y1: (bounds.y1 - y) * zoom,
  }
  const { width, height } = viewSize.value
  if (box.x1 < 0 || box.y1 < 0 || box.x0 > width || box.y0 > height) return null
  return box
})

const zoomLabel = computed(() => `${Math.round(camera.value.zoom * 100)}%`)

const zoomOutTarget = computed(() => zoomStep(camera.value.zoom, -1))
const zoomInTarget = computed(() => zoomStep(camera.value.zoom, 1))

// The text editor sits exactly over where the text will be drawn.
const editorStyle = computed(() => {
  void uiRevision.value // its colour changes on the same object
  const edit = textEdit.value
  if (!edit) return {}
  const { x, y, zoom } = camera.value
  const style = {
    left: `${(edit.x - x) * zoom}px`,
    top: `${(edit.y - y) * zoom}px`,
    fontSize: `${edit.fontSize * zoom}px`,
    fontFamily: 'var(--app-font-family)',
    lineHeight: String(TEXT_LINE_HEIGHT),
    color: edit.color,
    transform: edit.rotation ? `rotate(${edit.rotation}deg)` : undefined,
  }
  if (edit.shape) return { ...style, ...shapeEditorStyle.value }
  if (!edit.stickyNote) return style
  return {
    ...style,
    ...stickyNoteBoxStyle.value,
    padding: `${STICKY_NOTE_PADDING * zoom}px`,
    fontWeight: String(STICKY_NOTE_FONT_WEIGHT),
    lineHeight: String(STICKY_NOTE_LINE_HEIGHT),
    color: STICKY_NOTE_TEXT_COLOR,
  }
})

// Text in a shape goes over the shape's text area, at the height the shape has grown to
// so far. A textarea can't centre its text from top to bottom, so padding above it does,
// worked out from the lines the canvas would draw. It turns about the shape's middle,
// which needn't be the middle of the text area, as in a triangle.
const shapeEditorStyle = computed(() => {
  void uiRevision.value // its style changes on the same object
  const edit = textEdit.value
  const shape = edit?.shape && session.editedShape(editText.value)
  if (!edit || !shape) return {}
  const { x, y, zoom } = camera.value
  const area = shapeTextArea(shape)
  const height = shapeTextLines(shape).length * edit.fontSize * SHAPE_TEXT_LINE_HEIGHT
  const above = Math.max(0, (area.y1 - area.y0 - height) / 2)
  return {
    left: `${(area.x0 - x) * zoom}px`,
    top: `${(area.y0 - y) * zoom}px`,
    width: `${(area.x1 - area.x0) * zoom}px`,
    height: `${(area.y1 - area.y0) * zoom}px`,
    paddingTop: `${above * zoom}px`,
    fontWeight: String(SHAPE_FONT_WEIGHT),
    lineHeight: String(SHAPE_TEXT_LINE_HEIGHT),
    color: shapeTextColor(shape, theme.shapeText),
    transformOrigin: `${(shape.x + shape.w / 2 - area.x0) * zoom}px ${(shape.y + shape.h / 2 - area.y0) * zoom}px`,
  }
})

// Where a sticky note being written on is, at the height its text takes so far.
const stickyNoteBoxStyle = computed(() => {
  const edit = textEdit.value
  if (!edit?.stickyNote) return {}
  const { x, y, zoom } = camera.value
  return {
    left: `${(edit.x - x) * zoom}px`,
    top: `${(edit.y - y) * zoom}px`,
    width: `${edit.stickyNote.w * zoom}px`,
    height: `${stickyNoteHeight(editText.value, edit.stickyNote.w, edit.stickyNote.minH, edit.fontSize) * zoom}px`,
  }
})

// The paper goes behind the textarea, since only the paper tilts and not the text.
const stickyNotePaperStyle = computed(() => {
  void uiRevision.value // its colour changes on the same object
  const edit = textEdit.value
  if (!edit?.stickyNote) return {}
  const { zoom } = camera.value
  return {
    ...stickyNoteBoxStyle.value,
    background: edit.color,
    borderRadius: `${STICKY_NOTE_CORNER * zoom}px`,
    boxShadow: [
      `0 ${STICKY_NOTE_CONTACT_SHADOW_OFFSET * zoom}px ${STICKY_NOTE_CONTACT_SHADOW_BLUR * zoom}px var(--whiteboard-sticky-note-shadow-color)`,
      `0 ${STICKY_NOTE_SHADOW_OFFSET * zoom}px ${STICKY_NOTE_SHADOW_BLUR * zoom}px var(--whiteboard-sticky-note-shadow-color)`,
    ].join(', '),
    transform: edit.stickyNote.tilt ? `rotate(${edit.stickyNote.tilt}deg)` : undefined,
  }
})

// -----------------------------------------------------------------------
// Toolbar
// -----------------------------------------------------------------------

function setTool(tool: ToolName) {
  session.setTool(tool)
}

function setShowGrid(showGrid: boolean) {
  props.board.apply({ kind: 'settings', settings: { ...props.board.scene.settings, showGrid } })
}

function setSnapToGrid(snapToGrid: boolean) {
  props.board.apply({ kind: 'settings', settings: { ...props.board.scene.settings, snapToGrid } })
}

// The view shows the board's menu in the top bar, outside this component.
defineExpose({ fit, showItem, session, toolbarState, setShowGrid, setSnapToGrid })

// -----------------------------------------------------------------------
// Pointer
// -----------------------------------------------------------------------

function inputFrom(event: PointerEvent | MouseEvent): PointerInput {
  const rect = host.value!.getBoundingClientRect()
  const screenX = event.clientX - rect.left
  const screenY = event.clientY - rect.top
  const world = screenToWorld(camera.value, screenX, screenY)
  return { x: world.x, y: world.y, screenX, screenY, shift: event.shiftKey, alt: event.altKey }
}

function onWheel(event: WheelEvent) {
  event.preventDefault()
  const unit = event.deltaMode === 1 ? LINE_HEIGHT_PX : event.deltaMode === 2 ? host.value!.clientHeight : 1
  const deltaX = event.deltaX * unit
  const deltaY = event.deltaY * unit

  // A trackpad pinch arrives as a wheel event with ctrlKey set.
  if (event.ctrlKey || event.metaKey) {
    const speed = Math.abs(deltaY) < PINCH_STEP_LIMIT ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED
    const rect = host.value!.getBoundingClientRect()
    setCamera(zoomAt(camera.value, event.clientX - rect.left, event.clientY - rect.top, Math.exp(-deltaY * speed)))
    return
  }

  // Shift+wheel scrolls sideways on a mouse with only one wheel.
  if (event.shiftKey && deltaX === 0) setCamera(panBy(camera.value, -deltaY, 0))
  else setCamera(panBy(camera.value, -deltaX, -deltaY))
}

// Anywhere else in the window, Ctrl+wheel would zoom the whole page.
function blockPageZoom(event: WheelEvent) {
  if (event.ctrlKey || event.metaKey) event.preventDefault()
}

// A finger draws or selects like the mouse does, until a second one joins it.
let pinchCamera: Camera = camera.value // the view the pinch began with
let selectionBeforePress: string[] = []

const pinch = new PinchGesture({
  start() {
    // The first finger's press has been undone already if this carries on a pinch.
    if (!pinching.value) {
      pinching.value = true
      handles?.cancelDrag()
      session.cancelHandleDrag()
      session.cancelPress()
      session.setSelection(selectionBeforePress) // a press can change it right away
      syncBusy()
      handles?.setInteractive(false) // or the second finger could grab one
    }
    pinchCamera = camera.value
  },
  move({ clientX, clientY, dx, dy, scale }) {
    const rect = host.value!.getBoundingClientRect()
    setCamera(zoomAt(panBy(pinchCamera, dx, dy), clientX - rect.left, clientY - rect.top, scale))
  },
  end() {
    pinching.value = false
    handles?.setInteractive(!spaceHeld.value)
  },
})

function onPointerDown(event: PointerEvent) {
  if (pinch.down(event)) return
  selectionBeforePress = [...session.selection]
  lastPointer = { x: event.clientX, y: event.clientY }

  if (event.button === 1 || (event.button === 0 && spaceHeld.value)) {
    event.preventDefault()
    host.value!.setPointerCapture(event.pointerId)
    panning.value = true
    return
  }
  if (event.button !== 0) return

  const input = inputFrom(event)
  // A press on a handle belongs to Konva, which listens for it itself.
  if (handles?.hit(input.screenX, input.screenY)) return

  host.value!.setPointerCapture(event.pointerId)
  session.pointerDown(input)
  syncBusy()
}

function onPointerMove(event: PointerEvent) {
  if (pinch.move(event)) return
  if (panning.value) {
    setCamera(panBy(camera.value, event.clientX - lastPointer.x, event.clientY - lastPointer.y))
    lastPointer = { x: event.clientX, y: event.clientY }
    return
  }
  lastPointer = { x: event.clientX, y: event.clientY }
  // The browser merges fast pointer samples into one event, and a pen wants them all.
  const samples = event.getCoalescedEvents?.() ?? []
  if (samples.length > 1) for (const sample of samples) session.pointerMove(inputFrom(sample))
  else session.pointerMove(inputFrom(event))
}

function onPointerUp(event: PointerEvent) {
  if (pinch.up(event)) return
  if (panning.value) {
    panning.value = false
    return
  }
  session.pointerUp(inputFrom(event))
  syncBusy()
}

function onPointerCancel(event: PointerEvent) {
  if (pinch.up(event)) return
  panning.value = false
  session.cancelPress()
  syncBusy()
}

function onDoubleClick(event: MouseEvent) {
  if (session.toolName !== 'select') return
  const input = inputFrom(event)
  const reference = session.pageReferenceAt(input.x, input.y)
  if (!reference) {
    session.editTextAt(input.x, input.y)
    return
  }
  if (event.shiftKey) return
  // The page may have been deleted since the reference was last drawn, and then it's the
  // reference that has to say so, rather than opening onto a page that isn't there.
  const uuid = pageReferenceTarget(reference)
  if (pageIndex.value.has(uuid)) emit('openPage', uuid)
  else redrawPageReferences()
}

function onPointerEnter() {
  pointerOver = true
}

function onPointerLeave() {
  pointerOver = false
  session.pointerLeft()
}

// A middle press would otherwise start the browser's autoscroll.
function onMouseDown(event: MouseEvent) {
  if (event.button === 1) event.preventDefault()
}

// -----------------------------------------------------------------------
// Keyboard
// -----------------------------------------------------------------------

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

function pasteTarget() {
  const el = host.value!
  const rect = el.getBoundingClientRect()
  const { clientWidth: width, clientHeight: height } = el
  return pointerOver
    ? screenToWorld(camera.value, lastPointer.x - rect.left, lastPointer.y - rect.top)
    : screenToWorld(camera.value, width / 2, height / 2)
}

// Runs a command. False means it did nothing here, so the key keeps its usual job,
// such as copying text selected elsewhere on the page.
function run(command: BoardCommand): boolean {
  if (typeof command === 'object') {
    session.setTool(command.tool)
    return true
  }
  switch (command) {
    case 'undo': session.undo(); return true
    case 'redo': session.redo(); return true
    case 'selectAll': session.selectAll(); return true
    case 'delete': session.deleteSelection(); return true
    case 'duplicate': session.duplicate(); return true
    case 'addImage': pickImages(); return true
    case 'bringToFront': session.bringToFront(); return true
    case 'sendToBack': session.sendToBack(); return true
    case 'bringForward': session.bringForward(); return true
    case 'sendBackward': session.sendBackward(); return true
    case 'fit': fit(); return true
    case 'zoomTo100': zoomTo(1); return true
    case 'editText': return session.editSelection()
    case 'escape':
      if (session.busy) session.cancelPress()
      else session.setSelection([])
      return true
  }
}

function onKeyDown(event: KeyboardEvent) {
  if (isTyping(event.target)) return

  // Space only means "pan" with the pointer over the board. Elsewhere it keeps its
  // usual job, such as pressing a focused sidebar button.
  if (event.code === 'Space') {
    if (!pointerOver) return
    event.preventDefault()
    spaceHeld.value = true
    handles?.setInteractive(false)
    return
  }

  const command = commandFor(event)
  if (!command || (session.busy && command !== 'escape')) return
  if (run(command)) event.preventDefault()
}

function releaseSpace() {
  spaceHeld.value = false
  handles?.setInteractive(true)
}

function onKeyUp(event: KeyboardEvent) {
  if (event.code === 'Space') releaseSpace()
}

// Letting go of a key or the mouse in another window would otherwise go unseen.
function onWindowBlur() {
  releaseSpace()
  panning.value = false
  session.cancelPress()
  syncBusy()
}

// -----------------------------------------------------------------------
// Clipboard, and adding images
// -----------------------------------------------------------------------

function viewCentre() {
  const el = host.value!
  return screenToWorld(camera.value, el.clientWidth / 2, el.clientHeight / 2)
}

// Saves the files to the page, then adds them around a world point. A file that can't
// be saved is skipped, so the rest still arrive.
async function addImageFiles(files: File[], at: { x: number, y: number }) {
  const saved: { src: string, width: number, height: number }[] = []
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue
    try {
      const size = await imageFileSize(file)
      saved.push({ src: await saveImage(file), ...size })
    } catch (error) {
      console.error('[whiteboard] could not add an image:', error)
    }
  }
  const el = host.value
  if (!el || saved.length === 0) return

  const view = { width: el.clientWidth, height: el.clientHeight, zoom: camera.value.zoom }
  const placed = placeImages(saved, at, view)
  session.addImages(saved.map(({ src }, i) => ({ src, ...placed[i] })))
}

function linkPage(page: { uuid: string, type: PageType }) {
  const { x, y } = viewCentre()
  session.addPageReference(page.uuid, page.type, x, y)
}

function pickImages() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  input.addEventListener('change', () => {
    void addImageFiles(Array.from(input.files ?? []), viewCentre())
  })
  input.click()
}

function onDragOver(event: DragEvent) {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
}

function onDrop(event: DragEvent) {
  event.preventDefault()
  void addImageFiles(Array.from(event.dataTransfer?.files ?? []), inputFrom(event))
}

function onCopy(event: ClipboardEvent) {
  if (isTyping(event.target) || session.busy || !session.copy()) return
  event.clipboardData?.setData(BOARD_ITEMS_TYPE, '1')
  event.preventDefault()
}

function onCut(event: ClipboardEvent) {
  if (isTyping(event.target) || session.busy || !session.cut()) return
  event.clipboardData?.setData(BOARD_ITEMS_TYPE, '1')
  event.preventDefault()
}

// The system clipboard says which is newest: copying on the board marks it, and
// copying anywhere else replaces the mark.
function onPaste(event: ClipboardEvent) {
  if (isTyping(event.target) || session.busy || !event.clipboardData) return
  const at = pasteTarget()
  if (event.clipboardData.types.includes(BOARD_ITEMS_TYPE)) {
    event.preventDefault()
    session.paste(at.x, at.y)
    return
  }
  const files = Array.from(event.clipboardData.files)
  if (files.some((file) => file.type.startsWith('image/'))) {
    event.preventDefault()
    void addImageFiles(files, at)
  }
}

// -----------------------------------------------------------------------
// Text editing, in a textarea so the caret and input methods are the real thing
// -----------------------------------------------------------------------

function autosizeEditor() {
  const el = textarea.value
  if (!el || session.textEdit?.stickyNote || session.textEdit?.shape) return // their size follows from their text
  el.style.width = '0px'
  el.style.height = '0px'
  el.style.width = `${el.scrollWidth + 2}px`
  el.style.height = `${el.scrollHeight}px`
}

function onEditorInput() {
  session.setEditText(editText.value)
  autosizeEditor()
}

function commitEditor() {
  session.commitTextEdit(editText.value)
}

function onEditorKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    commitEditor()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    session.cancelTextEdit()
  }
}

// The session starts an edit, and the textarea appears for it.
watch(textEdit, (edit) => {
  if (!edit) return
  editText.value = edit.text
  void nextTick(() => {
    const el = textarea.value
    if (!el) return
    el.focus()
    el.select()
    autosizeEditor()
  })
})

// A new font size, from the settings panel while typing, changes how much room the text takes.
watch(() => {
  void uiRevision.value // the size changes on the same object
  return textEdit.value?.fontSize
}, () => void nextTick(autosizeEditor))

// -----------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------

onMounted(() => {
  refreshBoardFont() // the theme can have changed while no board was open
  const el = host.value!
  const source = {
    itemsIn(box: Parameters<Board['itemsIn']>[0]) {
      const items = props.board.itemsIn(box)
      return session.hidden.size > 0 ? items.filter((item) => !session.hidden.has(item.id)) : items
    },
    images: boardImages,
    pages: { get: (pageId: string) => pageIndex.value.get(pageId) ?? null },
    get background() {
      return backgroundColor()
    },
    get theme() {
      return theme
    },
  }
  renderer = new TileRenderer(el, source)
  overlay = new BoardOverlay(el, (dc) => session.paintOverlay(dc), source)
  handles = new SelectionHandles(el, {
    transformStart: () => {
      session.beginTransform()
      syncBusy()
    },
    transform: (matrix) => session.previewTransform(matrix),
    transformEnd: (matrix) => session.endTransform(matrix),
    resizeLimits: (w) => session.resizeLimits(w),
    snapsToGrid: () => session.resizeSnapsToGrid(),
    endDragStart: () => {
      session.beginEndDrag()
      syncBusy()
    },
    endDragMove: (end, x, y) => session.previewEnd(end, x, y),
    endDragEnd: (end, x, y) => session.finishEnd(end, x, y),
  })
  handles.setColors(theme)
  renderer.setBackdrop(currentBackdrop())
  resize()
  if (props.initialItem) session.setSelection([props.initialItem.id])

  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(el)
  // A new theme can change the background and every colour the items use, and tiles
  // are opaque, so everything is drawn again.
  stopWatchingTheme = onThemeChange(applyTheme)
  stopWatchingFont = onDefaultFontChange(onFontChanged)
  stopWatchingBoard = props.board.subscribe((changed) => {
    renderer?.setBackdrop(currentBackdrop())
    renderer?.invalidate(changed)
    checkGifs()
  })

  // Non-passive listeners, since preventDefault is what stops the page zooming.
  el.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('wheel', blockPageZoom, { passive: false })
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('copy', onCopy)
  window.addEventListener('cut', onCut)
  window.addEventListener('paste', onPaste)

  void renderer.whenSettled().then(() => emit('settled'))
})

onBeforeUnmount(() => {
  // Text still being typed counts as written.
  if (session.textEdit) commitEditor()

  host.value?.removeEventListener('wheel', onWheel)
  window.removeEventListener('wheel', blockPageZoom)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('copy', onCopy)
  window.removeEventListener('cut', onCut)
  window.removeEventListener('paste', onPaste)
  resizeObserver?.disconnect()
  stopWatchingTheme?.()
  stopWatchingFont?.()
  stopWatchingBoard?.()
  session.destroy()
  cancelAnimationFrame(gifCheckFrame)
  gifs.destroy()
  handles?.destroy()
  overlay?.destroy()
  renderer?.destroy()
  images.destroy()
  handles = null
  overlay = null
  renderer = null
})

</script>

<template>
  <div class="board-view" @dragover="onDragOver" @drop="onDrop">
    <div
      ref="host"
      class="board-canvas"
      :class="[cursorClass, { 'board-canvas--grab': spaceHeld, 'board-canvas--panning': panning }]"
      @pointerenter="onPointerEnter"
      @pointerleave="onPointerLeave"
      @mousedown="onMouseDown"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
      @dblclick="onDoubleClick"
    ></div>

    <ClickSpark ref="sparks" manual class="board-view__sparks" :spark-color="sparkColor" />

    <div v-if="textEdit?.stickyNote" class="board-view__sticky-note-paper" :style="stickyNotePaperStyle"></div>

    <textarea
      v-if="textEdit"
      ref="textarea"
      v-model="editText"
      class="board-view__text-editor"
      :class="{
        'board-view__text-editor--label': !textEdit.stickyNote && !textEdit.shape,
        'board-view__text-editor--roomy': !textEdit.stickyNote && !textEdit.shape && !textEdit.rotation,
        'board-view__text-editor--wrapped': textEdit.stickyNote || textEdit.shape,
        'board-view__text-editor--sticky-note': textEdit.stickyNote,
        'board-view__text-editor--shape': textEdit.shape,
      }"
      :style="editorStyle"
      :wrap="textEdit.stickyNote || textEdit.shape ? 'soft' : 'off'"
      :placeholder="textEdit.stickyNote ? t('editorWhiteboard.canvas.addText') : undefined"
      spellcheck="false"
      @input="onEditorInput"
      @keydown="onEditorKeydown"
      @blur="commitEditor"
    ></textarea>

    <SelectionMenu
      v-if="selectionMenuAnchor"
      :anchor="selectionMenuAnchor"
      :view-width="viewSize.width"
      :view-height="viewSize.height"
      :style-settings="styleSettings"
      @style="session.setStyle($event)"
      @preview-style="session.previewStyle($event)"
      @bring-to-front="session.bringToFront()"
      @bring-forward="session.bringForward()"
      @send-backward="session.sendBackward()"
      @send-to-back="session.sendToBack()"
      @duplicate="session.duplicate()"
      @delete="session.deleteSelection()"
    />

    <!-- A press here doesn't take the focus, so zooming doesn't commit text being typed. -->
    <div class="board-view__controls" role="toolbar" :aria-label="t('editorWhiteboard.view.label')" @mousedown.prevent>
      <button
        type="button"
        class="board-view__control"
        :title="t('editorWhiteboard.view.zoomOut')"
        :aria-label="t('editorWhiteboard.view.zoomOut')"
        :disabled="zoomOutTarget === null"
        @click="zoomTo(zoomOutTarget!)"
      >
        <ToolIcon name="minus" :size="16" />
      </button>
      <button
        type="button"
        class="board-view__control board-view__control--zoom"
        :title="t('editorWhiteboard.view.zoomReset')"
        :aria-label="t('editorWhiteboard.view.zoomResetLabel')"
        @click="zoomTo(1)"
      >
        {{ zoomLabel }}
      </button>
      <button
        type="button"
        class="board-view__control"
        :title="t('editorWhiteboard.view.zoomIn')"
        :aria-label="t('editorWhiteboard.view.zoomIn')"
        :disabled="zoomInTarget === null"
        @click="zoomTo(zoomInTarget!)"
      >
        <ToolIcon name="plus" :size="16" />
      </button>
      <span class="board-view__controls-sep" aria-hidden="true" />
      <button
        type="button"
        class="board-view__control"
        :title="t('editorWhiteboard.view.fit')"
        :aria-label="t('editorWhiteboard.view.fitLabel')"
        @click="fit"
      >
        <ToolIcon name="fit" :size="16" />
      </button>
    </div>

    <BoardToolbar
      :page-uuid="pageUuid"
      class="board-view__toolbar"
      :tool="toolbarState.tool"
      :can-undo="toolbarState.canUndo"
      :can-redo="toolbarState.canRedo"
      :pen-color="toolbarState.penColor"
      :highlighter-color="toolbarState.highlighterColor"
      :sticky-note-color="toolbarState.stickyNoteColor"
      :style-settings="styleSettings"
      @update:tool="setTool"
      @update:style="session.setStyle($event)"
      @preview-style="session.previewStyle($event)"
      @add-image="pickImages"
      @link-page="linkPage"
      @undo="session.undo()"
      @redo="session.redo()"
    />
  </div>
</template>

<style scoped>
  .board-view {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .board-canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
    touch-action: none;
  }

  .board-canvas--draw {
    cursor: crosshair;
  }

  /* Nested, to win over the component's own position: relative. */
  .board-view .board-view__sparks {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .board-canvas--text {
    cursor: text;
  }

  .board-canvas--link {
    cursor: pointer;
  }

  .board-canvas--grab {
    cursor: grab;
  }

  .board-canvas--panning {
    cursor: grabbing;
  }

  /* Transparent and chromeless, so it reads as editing the text in place. */
  .board-view__text-editor {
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
    min-width: 1px;
    transform-origin: center;
  }

  /* A label has nothing around it to show where it's being typed. An outline and not a
     border, which would move the text from where the canvas draws it. */
  .board-view__text-editor--label {
    outline: 1px solid var(--whiteboard-selection-color);
    outline-offset: 5px;
    border-radius: 1px;
  }

  /* Wide enough to see while there's little or no text. Not on a turned label, which turns
     about its middle and so would show its text in a different place. */
  .board-view__text-editor--roomy {
    min-width: 4em;
  }

  /* The same wrapping as the canvas does: see wrapText. */
  .board-view__text-editor--wrapped {
    box-sizing: border-box;
    white-space: pre-wrap;
    overflow-wrap: break-word;
  }

  /* Centred, as the canvas draws it (see paintText in shapes.ts). */
  .board-view__text-editor--shape {
    text-align: center;
  }

  .board-view__text-editor--sticky-note::placeholder {
    color: rgb(29 29 31 / 50%);
  }

  .board-view__sticky-note-paper {
    position: absolute;
    z-index: 3;
    pointer-events: none;
  }

  .board-view__toolbar {
    position: absolute;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    z-index: 4;
    width: max-content;
    max-width: calc(100% - 24px);
  }

  .board-view__controls {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 4;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    background: var(--toolbar-background);
    /* The buttons' 8px corners plus the 4px padding, so the curves run parallel. */
    border-radius: var(--radius-xl);
    box-shadow: var(--toolbar-shadow);
    user-select: none;
  }

  .board-view__controls-sep {
    flex: none;
    width: 1px;
    height: 24px;
    margin: 0 4px;
    background: var(--toolbar-separator-color);
    opacity: 0.35;
  }

  .board-view__control {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--toolbar-button-text-color);
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .board-view__control:hover:not(:disabled) {
    background: var(--toolbar-button-background-hover);
    color: var(--toolbar-button-text-color-hover);
    box-shadow: var(--toolbar-button-shadow-hover);
  }

  /* The same ring as buttons in a note (main.css). */
  .board-view__control:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: -2px;
  }

  .board-view__control:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .board-view__control--zoom {
    width: auto;
    min-width: 40px;
    padding: 0 6px;
    font-size: var(--font-size-2xs);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
</style>
