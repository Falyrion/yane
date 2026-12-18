import Konva from 'konva'
import { snappedResize } from '@/features/editor-whiteboard/model/grid'
import { DEFAULT_BOARD_THEME } from '@/features/editor-whiteboard/renderer/boardTheme'
import type { BoardTheme } from '@/features/editor-whiteboard/renderer/boardTheme'
import type { ResizeLimits } from '@/features/editor-whiteboard/items/types'
import type { Camera } from '@/features/editor-whiteboard/model/camera'
import type { Box, Matrix } from '@/features/editor-whiteboard/model/geometry'
import type { HandleTarget } from '@/features/editor-whiteboard/tools/boardSession'

// The selection's resize and rotate handles, and the two ends of a connector. This is
// the only part of the board that uses Konva: its Transformer is fiddly to rebuild,
// and it stays cheap here because it never holds the board's items. It works on one
// invisible rectangle around the selection, however many items that is, and reports
// what happened to that rectangle as a matrix.

export interface HandleEvents {
  transformStart(): void
  transform(matrix: Matrix): void
  transformEnd(matrix: Matrix): void
  // How small the selection can be resized to at a width in world units, if it has limits.
  resizeLimits(w: number): ResizeLimits | null
  // Whether resizing the selection snaps its edges to the grid.
  snapsToGrid(): boolean
  endDragStart(): void
  // Returns where the end should show, which may not be under the pointer.
  endDragMove(end: 'start' | 'end', x: number, y: number): { x: number, y: number }
  endDragEnd(end: 'start' | 'end', x: number, y: number): void
}

// Until setColors() is called, which the board does with its theme's colours.
const COLOR = DEFAULT_BOARD_THEME.selection
const ANCHOR_FILL = DEFAULT_BOARD_THEME.handleFill
// The resize handles are small squares with softened corners, and the line around the
// selection is a little heavier than a hairline so it holds up against busy content.
const HANDLE_PX = 10
const HANDLE_CORNER_PX = 2
const BORDER_PX = 2
const END_RADIUS_PX = 4
const END_STROKE_PX = 2
const MIN_BOX_PX = 8
const SAME_PX = 1e-6 // closer than this, an edge of the box hasn't moved

type HandleBox = ReturnType<Konva.Transformer['getClientRect']> & { rotation: number }

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
const ALL_ANCHORS = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right']

function asMatrix({ m }: Konva.Transform): Matrix {
  return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }
}

export class SelectionHandles {
  private readonly container = document.createElement('div')
  private readonly stage: Konva.Stage
  private readonly layer = new Konva.Layer()
  private readonly proxy = new Konva.Rect({ listening: false, strokeEnabled: false })
  private readonly transformer: Konva.Transformer
  private readonly startEnd: Konva.Circle
  private readonly endEnd: Konva.Circle
  private camera: Camera = { x: 0, y: 0, zoom: 1 }
  private zoom = 1
  // Alt resizes without snapping, and Shift keeps a box's proportions, as Konva does.
  // Konva reads them from its own events, which come after the box has been bounded.
  private alt = false
  private shift = false
  private readonly onModifiers = (event: KeyboardEvent | PointerEvent) => {
    this.alt = event.altKey
    this.shift = event.shiftKey
  }
  private startMatrix: Konva.Transform | null = null
  private dragging = false
  private cancelling = false

  constructor(host: HTMLElement, private readonly events: HandleEvents) {
    this.container.style.cssText = 'position:absolute;inset:0'
    host.append(this.container)
    this.stage = new Konva.Stage({ container: this.container, width: 1, height: 1 })
    this.stage.add(this.layer)

    this.transformer = new Konva.Transformer({
      rotationSnaps: [0, 45, 90, 135, 180, 225, 270, 315],
      rotateAnchorOffset: 25,
      anchorSize: HANDLE_PX,
      anchorCornerRadius: HANDLE_CORNER_PX,
      borderStroke: COLOR,
      borderStrokeWidth: BORDER_PX,
      anchorStroke: COLOR,
      // The same outline as a connector's ends, so all handles read equally blue.
      anchorStrokeWidth: END_STROKE_PX,
      anchorFill: ANCHOR_FILL,
      flipEnabled: false,
      ignoreStroke: true,
      boundBoxFunc: (oldBox, newBox) => {
        const box = this.withinLimits(oldBox, this.onGrid(oldBox, newBox))
        return box.width < MIN_BOX_PX || box.height < MIN_BOX_PX ? oldBox : box
      },
    })
    this.startEnd = this.makeEnd('start')
    this.endEnd = this.makeEnd('end')
    this.layer.add(this.proxy, this.transformer, this.startEnd, this.endEnd)

    this.transformer.on('transformstart', () => {
      this.dragging = true
      this.startMatrix = this.proxy.getTransform().copy()
      this.events.transformStart()
    })
    this.transformer.on('transform', () => this.events.transform(this.currentMatrix()))
    this.transformer.on('transformend', () => {
      const matrix = this.currentMatrix()
      this.dragging = false
      if (!this.cancelling) this.events.transformEnd(matrix)
    })

    for (const type of ['pointermove', 'pointerdown', 'keydown', 'keyup'] as const) {
      window.addEventListener(type, this.onModifiers, true)
    }

    this.show(null)
  }

  // The theme's selection colour for outlines and handles, and the fill inside them.
  setColors({ selection, handleFill }: Pick<BoardTheme, 'selection' | 'handleFill'>): void {
    this.transformer.borderStroke(selection)
    this.transformer.anchorStroke(selection)
    this.transformer.anchorFill(handleFill)
    for (const circle of [this.startEnd, this.endEnd]) {
      circle.stroke(selection)
      circle.fill(handleFill)
    }
    this.layer.batchDraw()
  }

  private makeEnd(end: 'start' | 'end'): Konva.Circle {
    const circle = new Konva.Circle({ fill: ANCHOR_FILL, stroke: COLOR, draggable: true, visible: false })
    circle.on('dragstart', () => {
      this.dragging = true
      this.events.endDragStart()
    })
    circle.on('dragmove', () => circle.position(this.events.endDragMove(end, circle.x(), circle.y())))
    circle.on('dragend', () => {
      this.dragging = false
      if (!this.cancelling) this.events.endDragEnd(end, circle.x(), circle.y())
    })
    return circle
  }

  // A box kept to the selection's limits, so it stays around what's being resized. The
  // edge opposite the handle stays put. A side handle only changes the width, so the
  // height is whatever that leaves it.
  private withinLimits(oldBox: HandleBox, newBox: HandleBox): HandleBox {
    const limits = this.events.resizeLimits(newBox.width / this.zoom)
    if (!limits) return newBox
    const width = Math.max(newBox.width, limits.minW * this.zoom)
    const sideHandle = this.transformer.getActiveAnchor()?.startsWith('middle-')
    const height = sideHandle ? limits.sameH * this.zoom : Math.max(newBox.height, limits.minH * this.zoom)
    return {
      ...newBox,
      x: Math.abs(newBox.x - oldBox.x) < SAME_PX ? newBox.x : newBox.x + newBox.width - width,
      y: Math.abs(newBox.y - oldBox.y) < SAME_PX ? newBox.y : newBox.y + newBox.height - height,
      width,
      height,
    }
  }

  // A box being resized, with the edges being dragged on grid lines when the board snaps.
  // A turned box only can when it's turned by quarters, so its edges run along the grid.
  private onGrid(oldBox: HandleBox, newBox: HandleBox): HandleBox {
    if (this.alt || !this.events.snapsToGrid()) return newBox
    const quarters = newBox.rotation / (Math.PI / 2)
    if (Math.abs(quarters - Math.round(quarters)) > 1e-3) return newBox
    const anchor = this.transformer.getActiveAnchor() ?? ''
    const corner = CORNERS.includes(anchor)
    const keepRatio = corner && (this.transformer.keepRatio() || this.shift)
    return this.handleBox(snappedResize(this.worldBox(oldBox), this.worldBox(newBox), keepRatio), newBox.rotation)
  }

  // The world box a handle box covers, which is the box itself when it's turned by quarters.
  private worldBox({ x, y, width, height, rotation }: HandleBox): Box {
    const cos = Math.round(Math.cos(rotation))
    const sin = Math.round(Math.sin(rotation))
    const xs = [x, x + cos * width, x - sin * height, x + cos * width - sin * height]
    const ys = [y, y + sin * width, y + cos * height, y + sin * width + cos * height]
    const { x: cx, y: cy } = this.camera
    return {
      x0: Math.min(...xs) / this.zoom + cx,
      y0: Math.min(...ys) / this.zoom + cy,
      x1: Math.max(...xs) / this.zoom + cx,
      y1: Math.max(...ys) / this.zoom + cy,
    }
  }

  // Back from worldBox: the handle box turned by quarters that covers a world box.
  private handleBox(box: Box, rotation: number): HandleBox {
    const cos = Math.round(Math.cos(rotation))
    const sin = Math.round(Math.sin(rotation))
    const { x: cx, y: cy } = this.camera
    const x0 = (box.x0 - cx) * this.zoom
    const y0 = (box.y0 - cy) * this.zoom
    const x1 = (box.x1 - cx) * this.zoom
    const y1 = (box.y1 - cy) * this.zoom
    const across = x1 - x0
    const down = y1 - y0
    return {
      // The corner Konva measures from is the one the box's sides run away from.
      x: cos - sin > 0 ? x0 : x1,
      y: sin + cos > 0 ? y0 : y1,
      width: cos !== 0 ? across : down,
      height: cos !== 0 ? down : across,
      rotation,
    }
  }

  // What the rectangle has been through since the drag began, in world units.
  private currentMatrix(): Matrix {
    return asMatrix(this.proxy.getTransform().copy().multiply(this.startMatrix!.copy().invert()))
  }

  setViewport(width: number, height: number): void {
    this.stage.size({ width, height })
  }

  setCamera(camera: Camera): void {
    this.camera = camera
    this.zoom = camera.zoom
    this.stage.scale({ x: camera.zoom, y: camera.zoom })
    this.stage.position({ x: -camera.x * camera.zoom, y: -camera.y * camera.zoom })
    this.sizeEnds()
    this.transformer.forceUpdate()
    this.layer.batchDraw()
  }

  // Handles stop being grabbable while something else has the pointer, as when
  // panning with space held.
  setInteractive(interactive: boolean): void {
    this.layer.listening(interactive)
  }

  // Lets go of a handle without reporting where it ended up. Where the handles belong is
  // for the next show() to say.
  cancelDrag(): void {
    this.cancelling = true
    this.transformer.stopTransform()
    this.startEnd.stopDrag()
    this.endEnd.stopDrag()
    this.cancelling = false
  }

  show(target: HandleTarget | null): void {
    // Konva owns these while they're being dragged.
    if (this.dragging) return

    this.proxy.visible(target?.kind === 'box')
    this.transformer.nodes(target?.kind === 'box' ? [this.proxy] : [])
    this.startEnd.visible(target?.kind === 'ends')
    this.endEnd.visible(target?.kind === 'ends')

    if (target?.kind === 'box') {
      // The item turns about its centre, and Konva about the rectangle's corner.
      const w = Math.max(target.w, 1)
      const h = Math.max(target.h, 1)
      const angle = (target.rotation * Math.PI) / 180
      const cx = target.x + target.w / 2
      const cy = target.y + target.h / 2
      this.proxy.setAttrs({
        x: cx - (w / 2) * Math.cos(angle) + (h / 2) * Math.sin(angle),
        y: cy - (w / 2) * Math.sin(angle) - (h / 2) * Math.cos(angle),
        width: w,
        height: h,
        rotation: target.rotation,
        scaleX: 1,
        scaleY: 1,
      })
      this.transformer.setAttrs({
        keepRatio: target.keepRatio,
        enabledAnchors: !target.resizable ? [] : target.keepRatio ? CORNERS : ALL_ANCHORS,
        rotateEnabled: target.rotatable,
      })
      this.transformer.forceUpdate()
    } else if (target?.kind === 'ends') {
      this.startEnd.position({ x: target.x0, y: target.y0 })
      this.endEnd.position({ x: target.x1, y: target.y1 })
      this.sizeEnds()
    }
    this.layer.batchDraw()
  }

  // Whether a screen point is on a handle, so Konva gets this press and not the tools.
  hit(screenX: number, screenY: number): boolean {
    if (!this.layer.listening()) return false
    return this.stage.getIntersection({ x: screenX, y: screenY }) !== null
  }

  destroy(): void {
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'keyup'] as const) {
      window.removeEventListener(type, this.onModifiers, true)
    }
    this.stage.destroy()
    this.container.remove()
  }

  // A constant size on screen, whatever the zoom.
  private sizeEnds() {
    for (const end of [this.startEnd, this.endEnd]) {
      end.radius(END_RADIUS_PX / this.zoom)
      end.strokeWidth(END_STROKE_PX / this.zoom)
    }
  }
}
