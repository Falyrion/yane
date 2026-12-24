<script setup lang="ts">

import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { TopBar, useFilesStore, useLinksStore } from '@/features/pages'
import { useGraphPrefsStore } from '@/features/settings'
import { currentNotesRoot } from '@/features/workspace'
import { defaultFontFamily, onDefaultFontChange } from '@/shared/theme/defaultFont'
import { PinchGesture } from '@/shared/pinchGesture'
import { readColorToken } from '@/shared/theme/themeTokens'
import GraphMenu from '@/features/graph/components/GraphMenu.vue'
import { buildGraph } from '@/features/graph/model/buildGraph'
import { fitBox, panBy, resized, screenToWorld, zoomAt, zoomStep } from '@/features/graph/model/camera'
import { graphMemoryFor } from '@/features/graph/model/graphMemory'
import { drawGraph } from '@/features/graph/renderer/drawGraph'
import type { Camera } from '@/features/graph/model/camera'
import type { LayoutNode } from '@/features/graph/model/graphLayout'
import type { GraphColors, GraphHighlight } from '@/features/graph/renderer/drawGraph'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

// Every page as a dot, with a line between pages that reference each other. Pages come
// from the tree and connections from the links store (both kept in the workspace store),
// so no page's body is read here, and the graph follows any change while it's open.

const WHEEL_ZOOM_SPEED = 0.002
const PINCH_ZOOM_SPEED = 0.01 // pinches report much smaller steps than a mouse wheel
const PINCH_STEP_LIMIT = 50
const LINE_HEIGHT_PX = 16
const DRAG_SLOP_PX = 4 // a press that moves further than this is a drag
const HIT_TOLERANCE_PX = 4
const HIGHLIGHT_FADE_MS = 150

const router = useRouter()
const filesStore = useFilesStore()
const linksStore = useLinksStore()
const graphPrefs = useGraphPrefsStore()

const host =ref<HTMLDivElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const grabbing = ref(false) // panning, or dragging a node
const overNode = ref(false)
const isEmpty = computed(() => filesStore.pages.length === 0)

const memory = graphMemoryFor(currentNotesRoot())
const { layout } = memory

const camera = shallowRef<Camera>(memory.camera ?? { x: 0, y: 0, zoom: 1 })
// Until the user moves the view, it keeps the whole graph in sight as it settles.
let followingGraph = memory.camera === null
let width = 0
let height = 0
let dpr = 1
let colors: GraphColors | null = null
let fontFamily = 'sans-serif'
let drawRequest = 0
let resizeObserver: ResizeObserver | undefined
let stopWatchingFont: (() => void) | undefined

// The node under the pointer. What's highlighted outlives it for as long as the fade out
// takes, which is why that's kept apart.
let hovered: LayoutNode | null = null
let highlight: GraphHighlight | null = null
let lastFadeStep = 0

// -----------------------------------------------------------------------
// Drawing
// -----------------------------------------------------------------------

// Moves the highlight along its fade, and asks for another frame if that's not done.
function stepHighlight() {
  if (!highlight) return
  const target = hovered ? 1 : 0
  if (highlight.amount === target) return

  const now = performance.now()
  const step = (now - lastFadeStep) / HIGHLIGHT_FADE_MS
  lastFadeStep = now
  highlight.amount = target > highlight.amount
    ? Math.min(target, highlight.amount + step)
    : Math.max(target, highlight.amount - step)

  if (highlight.amount === 0) highlight = null
  else if (highlight.amount !== target) requestDraw()
}

function draw() {
  drawRequest = 0
  stepHighlight()
  const ctx = canvas.value?.getContext('2d')
  if (!ctx || !colors || width === 0 || height === 0) return
  drawGraph(ctx, { width, height, dpr, camera: camera.value, nodes: layout.nodes, links: layout.links, colors, fontFamily, highlight, arrows: graphPrefs.showArrows })
}

function requestDraw() {
  if (!drawRequest) drawRequest = requestAnimationFrame(draw)
}

function setHovered(node: LayoutNode | null) {
  if (node === hovered) return
  const fadeWasDone = !highlight || highlight.amount === (hovered ? 1 : 0)
  hovered = node
  overNode.value = !!node
  if (node) {
    highlight = { uuid: node.uuid, neighbours: layout.neighboursOf(node.uuid), amount: highlight?.amount ?? 0 }
  }
  if (fadeWasDone) lastFadeStep = performance.now()
  requestDraw()
}

function followGraph() {
  if (!followingGraph || width === 0 || height === 0) return
  const box = layout.bounds()
  if (box) camera.value = fitBox(box, width, height)
}

function onTick() {
  followGraph()
  requestDraw()
  requestHoverCheck() // nodes move under a pointer that doesn't
}

// The canvas can't use CSS variables, so the colours are read from the theme's tokens
// (resolved, as a token may be written as var() or color-mix()).
function readTheme() {
  colors = {
    link: readColorToken('--graph-link-line-color', '#3f3f42'),
    label: readColorToken('--graph-label-text-color', '#b4b4b8'),
    highlight: readColorToken('--graph-highlight-color', '#f0efed'),
    nodes: {
      note: readColorToken('--graph-note-node-fill-color', '#a3a3a8'),
      whiteboard: readColorToken('--graph-whiteboard-node-fill-color', '#8583e6'),
    },
  }
  fontFamily = defaultFontFamily()
}

// Setting a canvas's size clears it, so this draws straight away.
function resize() {
  const el = host.value
  if (!el || !canvas.value) return
  const nextWidth = el.clientWidth
  const nextHeight = el.clientHeight
  dpr = window.devicePixelRatio || 1
  canvas.value.width = Math.round(nextWidth * dpr)
  canvas.value.height = Math.round(nextHeight * dpr)

  if (!followingGraph && width > 0) camera.value = resized(camera.value, width, height, nextWidth, nextHeight)
  width = nextWidth
  height = nextHeight
  followGraph()
  draw()
}

// -----------------------------------------------------------------------
// Input
// -----------------------------------------------------------------------

function pointerIn(event: { clientX: number, clientY: number }) {
  const rect = host.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left, y: event.clientY - rect.top }
}

function nodeAtScreen({ x, y }: { x: number, y: number }) {
  const world = screenToWorld(camera.value, x, y)
  return layout.nodeAt(world.x, world.y, HIT_TOLERANCE_PX / camera.value.zoom)
}

// Where the pointer last was over the graph, and what checks what's under it. Looking
// for a node walks all of them, so this happens at most once per frame, however many
// pointer moves and ticks come in.
let pointer: { x: number, y: number } | null = null
let hoverRequest = 0

function requestHoverCheck() {
  if (!hoverRequest && pointer && !press) hoverRequest = requestAnimationFrame(checkHover)
}

function checkHover() {
  hoverRequest = 0
  if (pointer && !press) setHovered(nodeAtScreen(pointer))
}

function onWheel(event: WheelEvent) {
  const unit = event.deltaMode === 1 ? LINE_HEIGHT_PX : event.deltaMode === 2 ? height : 1
  const delta = event.deltaY * unit
  // A trackpad pinch arrives as a wheel event with ctrlKey set.
  const pinching = event.ctrlKey && Math.abs(delta) < PINCH_STEP_LIMIT
  const { x, y } = pointerIn(event)
  zoomView(zoomAt(camera.value, x, y, Math.exp(-delta * (pinching ? PINCH_ZOOM_SPEED : WHEEL_ZOOM_SPEED))))
}

function zoomView(next: Camera) {
  camera.value = next
  followingGraph = false
  requestDraw()
  requestHoverCheck()
}

function zoomTo(zoom: number) {
  zoomView(zoomAt(camera.value, width / 2, height / 2, zoom / camera.value.zoom))
}

// Goes back to keeping the whole graph in sight.
function fit() {
  followingGraph = true
  followGraph()
  requestDraw()
  requestHoverCheck()
}

const zoomLabel = computed(() => `${Math.round(camera.value.zoom * 100)}%`)
const zoomOutTarget = computed(() => zoomStep(camera.value.zoom, -1))
const zoomInTarget = computed(() => zoomStep(camera.value.zoom, 1))

// The press being held. Once it moves, a press on a node drags that node, and a press
// anywhere else pans the view. `grabOffset` keeps the node from jumping to the pointer,
// wherever on it the press landed.
interface Press {
  startX: number
  startY: number
  lastX: number
  lastY: number
  node: LayoutNode | null
  grabOffset: { x: number, y: number }
}
let press: Press | null = null

// A second finger takes over from the press the first one began.
let pinchCamera: Camera = camera.value // the view the pinch began with

const pinch = new PinchGesture({
  start() {
    pointer = null
    endPress()
    setHovered(null)
    followingGraph = false // it would move the view away from under the fingers
    pinchCamera = camera.value
  },
  move({ clientX, clientY, dx, dy, scale }) {
    const { x, y } = pointerIn({ clientX, clientY })
    zoomView(zoomAt(panBy(pinchCamera, dx, dy), x, y, scale))
  },
  end() {},
})

function onPointerDown(event: PointerEvent) {
  if (pinch.down(event)) return
  if (event.button !== 0 && event.button !== 1) return
  host.value!.setPointerCapture(event.pointerId)

  const at = pointerIn(event)
  const node = event.button === 0 ? nodeAtScreen(at) : null
  const world = screenToWorld(camera.value, at.x, at.y)
  press = {
    startX: event.clientX,
    startY: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    node,
    grabOffset: node ? { x: node.x! - world.x, y: node.y! - world.y } : { x: 0, y: 0 },
  }
  if (node) setHovered(node)
}

function onPointerMove(event: PointerEvent) {
  if (pinch.move(event)) return
  pointer = pointerIn(event)
  if (!press) {
    requestHoverCheck()
    return
  }

  if (!grabbing.value) {
    if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < DRAG_SLOP_PX) return
    grabbing.value = true
    followingGraph = false
    if (press.node) layout.startDrag(press.node)
  }

  if (press.node) {
    const world = screenToWorld(camera.value, pointer.x, pointer.y)
    layout.dragTo(press.node, world.x + press.grabOffset.x, world.y + press.grabOffset.y)
  } else {
    camera.value = panBy(camera.value, event.clientX - press.lastX, event.clientY - press.lastY)
  }
  press.lastX = event.clientX
  press.lastY = event.clientY
  requestDraw()
}

// Also for a cancelled pointer.
function onPointerUp(event: PointerEvent) {
  if (!pinch.up(event)) endPress()
}

// Ends the press, letting go of a dragged node.
function endPress() {
  if (press?.node && grabbing.value) layout.endDrag(press.node)
  press = null
  grabbing.value = false
  requestHoverCheck()
}

function onDoubleClick(event: MouseEvent) {
  const node = nodeAtScreen(pointerIn(event))
  if (node) void router.push(`/edit-file/${node.uuid}`)
}

function onPointerLeave() {
  pointer = null
  if (!press) setHovered(null)
}

// -----------------------------------------------------------------------
// Lifetime
// -----------------------------------------------------------------------

layout.resume(onTick)

watch(
  () => buildGraph(filesStore.pages, linksStore.links),
  (data) => {
    layout.update(data)
    if (highlight) highlight.neighbours = layout.neighboursOf(highlight.uuid)
    followGraph()
    requestDraw()
    requestHoverCheck() // the node under the pointer may be gone
  },
  { immediate: true },
)

watch(() => graphPrefs.showArrows, requestDraw)

onMounted(() => {
  readTheme()
  resize()
  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(host.value!)
  stopWatchingFont = onDefaultFontChange(() => {
    readTheme()
    requestDraw()
  })
})

onBeforeUnmount(() => {
  endPress()
  layout.pause()
  memory.camera = followingGraph ? null : camera.value
  cancelAnimationFrame(drawRequest)
  cancelAnimationFrame(hoverRequest)
  resizeObserver?.disconnect()
  stopWatchingFont?.()
})

</script>

<template>
  <main class="graph-view">
    <TopBar :title="t('graph.title')">
      <template #more-menu>
        <GraphMenu :arrows="graphPrefs.showArrows" @update:arrows="graphPrefs.setShowArrows" />
      </template>
    </TopBar>

    <div class="graph-view__canvas" @wheel.prevent="onWheel">
      <div
        ref="host"
        class="graph"
        :class="{ 'graph--grabbing': grabbing, 'graph--over-node': overNode }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @pointerleave="onPointerLeave"
        @dblclick="onDoubleClick"
      >
        <canvas ref="canvas" class="graph__canvas" role="img" :aria-label="t('graph.canvasLabel')" />
        <p v-if="isEmpty" class="graph__empty">{{ t('graph.empty') }}</p>
      </div>

      <div v-if="!isEmpty" class="graph__controls" role="toolbar" :aria-label="t('graph.controls.label')">
        <button
          type="button"
          class="graph__control"
          :title="t('graph.controls.zoomOut')"
          :aria-label="t('graph.controls.zoomOut')"
          :disabled="zoomOutTarget === null"
          @click="zoomTo(zoomOutTarget!)"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M200-440v-80h560v80H200Z"/></svg>
        </button>
        <button
          type="button"
          class="graph__control graph__control--zoom"
          :title="t('graph.controls.zoomReset')"
          :aria-label="t('graph.controls.zoomResetLabel')"
          @click="zoomTo(1)"
        >
          {{ zoomLabel }}
        </button>
        <button
          type="button"
          class="graph__control"
          :title="t('graph.controls.zoomIn')"
          :aria-label="t('graph.controls.zoomIn')"
          :disabled="zoomInTarget === null"
          @click="zoomTo(zoomInTarget!)"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></svg>
        </button>
        <span class="graph__controls-sep" aria-hidden="true" />
        <button
          type="button"
          class="graph__control"
          :title="t('graph.controls.fit')"
          :aria-label="t('graph.controls.fitLabel')"
          @click="fit"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M120-600v-240h240v80H200v160h-80Zm480-160v-80h240v240h-80v-160H600ZM120-120v-240h80v160h160v80H120Zm480 0v-80h160v-160h80v240H600Z"/></svg>
        </button>
      </div>
    </div>
  </main>
</template>

<style scoped>
/* --------------------------------------------------------------------------
Main view styling
-------------------------------------------------------------------------- */

/* Exactly the pane's height, so .main-content never gets a scrollbar. */
.graph-view {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--graph-background);
}

.graph-view__canvas {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
}

.graph {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  background: var(--graph-background);
  cursor: grab;
  user-select: none;
  touch-action: none;
}

.graph--over-node {
  cursor: pointer;
}

.graph--grabbing {
  cursor: grabbing;
}

.graph__canvas {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}

.graph__empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  color: var(--graph-empty-text-color);
  pointer-events: none;
}

/* --------------------------------------------------------------------------
Zoom and fit controlls
-------------------------------------------------------------------------- */

.graph__controls {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  background: var(--toolbar-background);
  border-radius: var(--radius-sm);
  box-shadow: var(--toolbar-shadow);
  user-select: none;
}

.graph__controls-sep {
  flex: none;
  width: 1px;
  height: 24px;
  margin: 0 4px;
  background: var(--toolbar-separator-color);
  opacity: 0.35;
}

.graph__control {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--toolbar-button-text-color);
  cursor: pointer;
  transition-property: background-color, color;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

.graph__control:hover:not(:disabled) {
  background: var(--toolbar-button-background-hover);
  color: var(--toolbar-button-text-color-hover);
  box-shadow: var(--toolbar-button-shadow-hover);
}

.graph__control:disabled {
  opacity: 0.4;
  cursor: default;
}

.graph__control--zoom {
  width: auto;
  min-width: 40px;
  padding: 0 6px;
  font-size: var(--font-size-2xs);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
</style>
