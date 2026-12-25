import { beforeEach, describe, expect, it, vi } from 'vitest'
import { connectorEnds, curveOf, linkOf, makeConnector } from '@/features/editor-whiteboard/items/connector'
import { makeImage } from '@/features/editor-whiteboard/items/image'
import { makePen } from '@/features/editor-whiteboard/items/pen'
import { anchorPoint, hitTestItem, itemBounds } from '@/features/editor-whiteboard/items/registry'
import { makeBoxShape, withShapeText } from '@/features/editor-whiteboard/items/shapes'
import { makeStickyNote, STICKY_NOTE_COLORS } from '@/features/editor-whiteboard/items/stickyNote'
import { RANDOM_COLOR } from '@/features/editor-whiteboard/items/styles'
import { makeText } from '@/features/editor-whiteboard/items/text'
import { DrawContext } from '@/features/editor-whiteboard/items/types'
import { Board } from '@/features/editor-whiteboard/model/board'
import { decodePoints } from '@/features/editor-whiteboard/model/points'
import { BoardSession } from './boardSession'
import type { BoardItem, CanvasContext, ItemStyle } from '@/features/editor-whiteboard/items/types'
import type { EncodedPoints } from '@/features/editor-whiteboard/model/points'
import type { Scene } from '@/features/editor-whiteboard/model/scene'
import type { PointerInput, SessionHost, ToolName } from './boardSession'

const STYLE: ItemStyle = { stroke: '#fff', strokeWidth: 2, lineStyle: 'solid' }

function rect(id: string, x = 0, y = 0, w = 100, h = 100): BoardItem {
  return makeBoxShape(id, 'rect', x, y, x + w, y + h, STYLE)
}

let zoom = 1
let host: SessionHost

function open(...items: BoardItem[]) {
  const board = new Board({ version: 1, settings: {}, items } as Scene)
  const session = new BoardSession(board, host)
  session.styles = { shape: { ...STYLE }, connector: { ...STYLE }, pen: { ...STYLE }, highlighter: { stroke: '#ff0', strokeWidth: 24 }, text: { stroke: STYLE.stroke, fontSize: 20 }, stickyNote: { fill: '#f2d675', fontSize: 15 }, image: {}, pageReference: {} }
  return { board, session }
}

// Pointer input at a world position, with the screen matching it.
const at = (x: number, y: number, shift = false): PointerInput => ({ x, y, screenX: x * zoom, screenY: y * zoom, shift })

function press(session: BoardSession, ...points: [number, number][]) {
  session.pointerDown(at(...points[0]))
  for (const point of points.slice(1)) session.pointerMove(at(...point))
  session.pointerUp(at(...points[points.length - 1]))
}

const ids = (board: Board) => board.scene.items.map((item) => item.id)
const snapshot = (board: Board) => JSON.stringify(board.scene.items)

beforeEach(() => {
  zoom = 1
  host = {
    zoom: () => zoom,
    invalidate: vi.fn(),
    requestOverlay: vi.fn(),
    drawOverlayNow: vi.fn(),
    whenDrawn: () => Promise.resolve(),
    uiChanged: vi.fn(),
    handlesChanged: vi.fn(),
  }
})

// Every tool that makes something undoes back to where it started, and redoes.
function expectUndoRedo(board: Board, session: BoardSession, before: string) {
  const after = snapshot(board)
  expect(after).not.toBe(before)
  session.undo()
  expect(snapshot(board)).toBe(before)
  session.redo()
  expect(snapshot(board)).toBe(after)
}

describe('pen', () => {
  it('adds a stroke when the pen lifts, not before', () => {
    const { board, session } = open()
    session.setTool('pen')
    session.pointerDown(at(10, 10))
    session.pointerMove(at(20, 15))
    session.pointerMove(at(30, 40))
    expect(board.liveCount).toBe(0)
    session.pointerUp(at(30, 40))

    expect(board.liveCount).toBe(1)
    const item = board.scene.items[0]
    expect(item).toMatchObject({ type: 'pen', x: 10, y: 10, w: 20, h: 30, ...STYLE })
    expect(Array.from(decodePoints(item.pts as EncodedPoints))).toEqual([10, 10, 20, 15, 30, 40])
  })

  it('leaves nothing behind for a click with no movement', () => {
    const { board, session } = open()
    session.setTool('pen')
    press(session, [10, 10])
    expect(board.liveCount).toBe(0)
    expect(board.canUndo).toBe(false)
  })

  it('undoes as one step', () => {
    const { board, session } = open()
    session.setTool('pen')
    press(session, [0, 0], [5, 5], [10, 0])
    expectUndoRedo(board, session, '[]')
  })

  it('is dropped when the press is cancelled', () => {
    const { board, session } = open()
    session.setTool('pen')
    session.pointerDown(at(0, 0))
    session.pointerMove(at(50, 50))
    session.cancelPress()
    session.pointerUp(at(50, 50))
    expect(board.liveCount).toBe(0)
  })
})

describe('highlighter', () => {
  const STROKE: [number, number][] = [[0, 0], [50, 0], [100, 0]]
  const highlight = (id: string) => makePen(id, [0, 0, 100, 0], { stroke: '#ff0', strokeWidth: 24 }, 'highlighter')

  it('draws a stroke of its own kind, with its own style', () => {
    const { board, session } = open()
    session.setTool('highlighter')
    press(session, ...STROKE)
    expect(board.scene.items[0]).toMatchObject({ type: 'highlighter', x: 0, y: 0, w: 100, stroke: '#ff0', strokeWidth: 24 })
    expect(board.scene.items[0].lineStyle).toBeUndefined()
    expectUndoRedo(board, session, '[]')
  })

  it('has colour and thickness to set, remembered apart from the pen', () => {
    const { session } = open()
    session.setTool('highlighter')
    expect(session.styleSettings().settings.map((setting) => setting.field)).toEqual(['stroke', 'strokeWidth'])
    session.setStyle({ strokeWidth: 36 })
    expect(session.styles.highlighter.strokeWidth).toBe(36)
    expect(session.styles.pen.strokeWidth).toBe(STYLE.strokeWidth)
  })

  it('shares no settings with a pen', () => {
    const { session } = open(makePen('p', [0, 0, 100, 0], STYLE), highlight('h'))
    session.setSelection(['h', 'p'])
    expect(session.styleSettings().settings).toEqual([])
  })

  it('draws the stroke being made see-through, and leaves nothing else that way', () => {
    const { session } = open()
    session.setTool('highlighter')
    session.pointerDown(at(0, 0))
    session.pointerMove(at(50, 0))
    session.pointerMove(at(100, 0))

    const alphas: number[] = []
    const ctx = {
      globalAlpha: 1,
      strokeStyle: '',
      lineWidth: 1,
      setLineDash: vi.fn(),
      stroke() {
        alphas.push(ctx.globalAlpha)
      },
    }
    vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} quadraticCurveTo() {} })
    session.paintOverlay(new DrawContext(ctx as unknown as CanvasContext, 1))
    vi.unstubAllGlobals()
    expect(alphas).toEqual([0.4])
    expect(ctx.globalAlpha).toBe(1)
  })

  describe('a click on a highlight', () => {
    it('goes to what it marks', () => {
      const { session } = open(rect('under'), highlight('h'))
      press(session, [50, 0])
      expect([...session.selection]).toEqual(['under'])
    })

    it('selects the highlight if nothing else is there', () => {
      const { session } = open(rect('under', 0, 500), highlight('h'))
      press(session, [50, 0])
      expect([...session.selection]).toEqual(['h'])
    })

    it('stays on the highlight once that is selected, so it can be dragged', () => {
      const { board, session } = open(rect('under'), highlight('h'))
      session.setSelection(['h'])
      press(session, [50, 0], [60, 20])
      expect(board.get('h')).toMatchObject({ x: 10, y: 20 })
      expect(board.get('under')).toMatchObject({ x: 0, y: 0 })
    })

    it('still edits the text it marks', () => {
      const label = makeText('t', 'hi', 0, 0, 20, '#fff')
      const { session } = open(label, highlight('h'))
      session.editTextAt(5, 5)
      expect(session.textEdit?.item?.id).toBe('t')
    })
  })

  it('leaves the overlay at once when the board shows it, so it is never there twice', async () => {
    const { session } = open()
    session.setTool('highlighter')
    press(session, ...STROKE)
    expect(host.drawOverlayNow).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(host.drawOverlayNow).toHaveBeenCalledOnce()
  })

  it('is what an eraser takes first', () => {
    const { board, session } = open(rect('under'), highlight('h'))
    session.setTool('eraser')
    press(session, [50, 0])
    expect(ids(board)).toEqual(['under'])
  })
})

describe('shapes and connectors', () => {
  const SHAPES: ToolName[] = ['roundedRect', 'rect', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star']

  it.each(SHAPES)('%s fills the dragged box, whichever way it was dragged', (tool) => {
    const { board, session } = open()
    session.setTool(tool)
    press(session, [100, 100], [40, 60])
    expect(board.scene.items[0]).toMatchObject({ type: tool, x: 40, y: 60, w: 60, h: 40, ...STYLE })
    expectUndoRedo(board, session, '[]')
  })

  it.each(['arrow', 'doubleArrow', 'line'] as ToolName[])('%s keeps which end is which', (tool) => {
    const { board, session } = open()
    session.setTool(tool)
    press(session, [100, 100], [40, 60])
    expect(board.scene.items[0]).toMatchObject({ type: tool, x: 40, y: 60, w: 60, h: 40, points: [100, 100, 40, 60] })
    expectUndoRedo(board, session, '[]')
  })

  it('makes nothing from a stray click', () => {
    const { board, session } = open()
    for (const tool of ['rect', 'arrow'] as ToolName[]) {
      session.setTool(tool)
      press(session, [10, 10])
      press(session, [10, 10], [10.5, 10.5])
    }
    expect(board.liveCount).toBe(0)
  })

  it('keeps a straight connector, which has a box with no height', () => {
    const { board, session } = open()
    session.setTool('line')
    press(session, [0, 50], [100, 50])
    expect(board.scene.items[0]).toMatchObject({ h: 0, w: 100 })
  })

  it('counts size on screen, so a small shape is possible zoomed in', () => {
    zoom = 16
    const { board, session } = open()
    session.setTool('rect')
    press(session, [10, 10], [11, 11])
    expect(board.liveCount).toBe(1)
  })
})

describe('select', () => {
  it('selects the top item under a click, and clears on empty space', () => {
    const { session } = open(rect('bottom'), rect('top'))
    press(session, [50, 0])
    expect([...session.selection]).toEqual(['top'])
    press(session, [500, 500])
    expect(session.selection.size).toBe(0)
  })

  it('tells the host about a click on empty space, but not on an item or a drag', () => {
    const emptyClicked = vi.fn()
    host.emptyClicked = emptyClicked
    zoom = 2
    const { session } = open(rect('a'))
    press(session, [50, 0])
    press(session, [500, 500], [600, 600])
    expect(emptyClicked).not.toHaveBeenCalled()
    press(session, [500, 500], [501, 500])
    expect(emptyClicked).toHaveBeenCalledExactlyOnceWith(1000, 1000)
    session.setTool('pen')
    press(session, [500, 500])
    expect(emptyClicked).toHaveBeenCalledOnce()
  })

  describe('a shape around other items', () => {
    const filled = (id: string) => ({ ...rect(id, 0, 0, 200, 200), fill: '#f2d675' })

    it('is selected on its border, and not inside it, filled or not', () => {
      for (const frame of [rect('frame', 0, 0, 200, 200), filled('frame')]) {
        const { session } = open(frame)
        press(session, [100, 100])
        expect(session.selection.size).toBe(0)
        press(session, [100, 0])
        expect([...session.selection]).toEqual(['frame'])
      }
    })

    it('leaves the items in it to be selected, whichever is on top', () => {
      const label = makeText('t', 'hi', 100, 100, 20, '#fff')
      for (const items of [[rect('frame', 0, 0, 200, 200), label], [label, rect('frame', 0, 0, 200, 200)]]) {
        const { session } = open(...items)
        press(session, [105, 105])
        expect([...session.selection]).toEqual(['t'])
        session.setSelection(['frame'])
        press(session, [105, 105])
        expect([...session.selection]).toEqual(['t'])
      }
    })

    it('does not let a click reach what its fill covers', () => {
      const { session } = open(makeText('t', 'hi', 100, 100, 20, '#fff'), filled('frame'))
      press(session, [105, 105])
      expect(session.selection.size).toBe(0)
    })

    it('lets a marquee start inside it', () => {
      for (const frame of [rect('frame', 0, 0, 400, 400), { ...rect('frame', 0, 0, 400, 400), fill: '#f2d675' }]) {
        const { board, session } = open(frame, rect('a', 100, 100), rect('b', 250, 100))
        press(session, [80, 80], [360, 220])
        expect([...session.selection].sort()).toEqual(['a', 'b'])
        expect(board.canUndo).toBe(false)
      }
    })

    it('is selected by a marquee that reaches its border, or goes around it', () => {
      const { session } = open(rect('frame', 0, 0, 400, 400), rect('a', 100, 100))
      press(session, [80, 80], [420, 220])
      expect([...session.selection].sort()).toEqual(['a', 'frame'])
      press(session, [-20, -20], [420, 420])
      expect([...session.selection].sort()).toEqual(['a', 'frame'])
    })

    it('stays when the eraser is used inside it, until that reaches its border', () => {
      const { board, session } = open(rect('a', 100, 100), rect('frame', 0, 0, 400, 400))
      session.setTool('eraser')
      press(session, [80, 150], [300, 150])
      expect(ids(board)).toEqual(['frame'])
      press(session, [300, 150], [420, 150])
      expect(ids(board)).toEqual([])
    })

    it('does not let the eraser reach what its fill covers', () => {
      const { board, session } = open(makeText('t', 'hi', 100, 100, 20, '#fff'), filled('frame'))
      session.setTool('eraser')
      press(session, [105, 105])
      expect(ids(board)).toEqual(['t', 'frame'])
    })

    it('can be dragged from inside once it is selected', () => {
      const { board, session } = open(rect('frame', 0, 0, 200, 200))
      session.setSelection(['frame'])
      press(session, [100, 100], [130, 110])
      expect(board.get('frame')).toMatchObject({ x: 30, y: 10 })
    })

    it('is written in from inside, but not over a label there', () => {
      const { session } = open(makeText('t', 'hi', 100, 100, 20, '#fff'), rect('frame', 0, 0, 200, 200))
      session.editTextAt(105, 105)
      expect(session.textEdit?.item?.id).toBe('t')
      session.cancelTextEdit()
      session.editTextAt(40, 40)
      expect(session.textEdit?.shape?.id).toBe('frame')
    })
  })

  it('adds and removes with shift', () => {
    const { session } = open(rect('a'), rect('b', 200, 0))
    session.pointerDown(at(50, 0))
    session.pointerUp(at(50, 0))
    session.pointerDown(at(250, 0, true))
    session.pointerUp(at(250, 0, true))
    expect([...session.selection].sort()).toEqual(['a', 'b'])
    session.pointerDown(at(50, 0, true))
    session.pointerUp(at(50, 0, true))
    expect([...session.selection]).toEqual(['b'])
  })

  it('selects by marquee, adding with shift', () => {
    const { session } = open(rect('a'), rect('b', 200, 0), rect('c', 1000, 0))
    press(session, [-10, -10], [300, 150])
    expect([...session.selection].sort()).toEqual(['a', 'b'])

    session.pointerDown(at(900, -10, true))
    session.pointerMove(at(1200, 200, true))
    session.pointerUp(at(1200, 200, true))
    expect([...session.selection].sort()).toEqual(['a', 'b', 'c'])
  })

  it('narrows a group to one item on a click, but not on a drag', () => {
    const { session } = open(rect('a'), rect('b', 200, 0))
    session.selectAll()
    press(session, [50, 0], [60, 10])
    expect(session.selection.size).toBe(2)
    press(session, [60, 10])
    expect([...session.selection]).toEqual(['a'])
  })

  it('moves the selection only once the drag is done, as one undo', () => {
    const { board, session } = open(rect('a'), rect('other', 500, 0))
    const before = snapshot(board)
    session.pointerDown(at(50, 0))
    session.pointerMove(at(60, 20))
    expect(board.get('a')!.x).toBe(0) // still where it was
    expect(session.hidden.has('a')).toBe(true) // and on the overlay
    session.pointerUp(at(60, 20))

    expect(board.get('a')).toMatchObject({ x: 10, y: 20 })
    expect(session.hidden.size).toBe(0)
    expect([...session.selection]).toEqual(['a'])
    expectUndoRedo(board, session, before)
  })

  it('moves every kind of item, keeping their parts together', () => {
    const pen = makePen('pen', [0, 0, 10, 10, 20, 0], STYLE)
    const arrow = makeConnector('arrow', 'arrow', 0, 0, 100, 100, STYLE)
    const label = makeText('label', 'hi', 0, 0, 20, '#fff')
    const { board, session } = open(pen, arrow, label)
    session.selectAll()
    press(session, [50, 50], [80, 90])

    const moved = board.get('pen')!
    expect(moved).toMatchObject({ x: 30, y: 40 })
    expect(Array.from(decodePoints(moved.pts as EncodedPoints)).slice(0, 2)).toEqual([30, 40])
    expect(board.get('arrow')).toMatchObject({ x: 30, y: 40, points: [30, 40, 130, 140] })
    expect(board.get('label')).toMatchObject({ x: 30, y: 40 })
  })

  it('drags a group from empty space inside its box', () => {
    const { board, session } = open(rect('a'), rect('b', 200, 200))
    session.selectAll()
    press(session, [150, 150], [160, 150])
    expect(board.get('a')!.x).toBe(10)
    expect(board.get('b')!.x).toBe(210)
    expect(session.selection.size).toBe(2)
  })

  it('records nothing for a drag that ends where it began', () => {
    const { board, session } = open(rect('a'))
    press(session, [50, 0], [90, 40], [50, 0])
    expect(board.canUndo).toBe(false)
    expect(session.hidden.size).toBe(0)
  })

  it('puts everything back when a drag is cancelled', () => {
    const { board, session } = open(rect('a'))
    const before = snapshot(board)
    session.pointerDown(at(50, 0))
    session.pointerMove(at(90, 40))
    session.cancelPress()
    expect(snapshot(board)).toBe(before)
    expect(session.hidden.size).toBe(0)
    expect(session.selection.size).toBe(1)
  })

  it('tells the renderer to take moved items off the board and back', () => {
    const { session } = open(rect('a'))
    session.pointerDown(at(50, 0))
    session.pointerMove(at(90, 40))
    expect(host.invalidate).toHaveBeenCalledTimes(1)
    session.pointerUp(at(90, 40))
    expect(host.invalidate).toHaveBeenCalledTimes(2)
  })

  it('drops a selected item that an undo removed', () => {
    const { board, session } = open()
    session.setTool('rect')
    press(session, [0, 0], [100, 100])
    session.setTool('select')
    session.setSelection([board.scene.items[0].id])
    session.undo()
    expect(session.selection.size).toBe(0)
  })
})

describe('eraser', () => {
  it('removes what it crosses, and one release is one undo', () => {
    const { board, session } = open(rect('a'), rect('b', 200, 0), rect('c', 400, 0), rect('keep', 0, 500))
    const before = snapshot(board)
    session.setTool('eraser')
    session.pointerDown(at(50, 50))
    session.pointerMove(at(450, 50))
    expect(board.liveCount).toBe(4) // only hidden so far
    expect([...session.hidden].sort()).toEqual(['a', 'b', 'c'])
    session.pointerUp(at(450, 50))

    expect(ids(board)).toEqual(['keep'])
    expect(session.hidden.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('checks the path between far-apart pointer samples', () => {
    const { board, session } = open(rect('between', 500, 0, 10, 100))
    session.setTool('eraser')
    press(session, [0, 50], [1000, 50])
    expect(board.liveCount).toBe(0)
  })

  it('removes only the top item for one press in one place', () => {
    const { board, session } = open(rect('bottom'), rect('top'))
    session.setTool('eraser')
    press(session, [50, 0])
    expect(ids(board)).toEqual(['bottom'])
  })

  it('restores everything when cancelled', () => {
    const { board, session } = open(rect('a'))
    session.setTool('eraser')
    session.pointerDown(at(50, 0))
    expect(session.hidden.has('a')).toBe(true)
    session.cancelPress()
    expect(board.liveCount).toBe(1)
    expect(session.hidden.size).toBe(0)
    expect(board.canUndo).toBe(false)
  })
})

describe('text', () => {
  it('starts a new label where clicked, added only when committed', () => {
    const { board, session } = open()
    session.setTool('text')
    press(session, [30, 40])
    expect(session.textEdit).toMatchObject({ item: null, x: 30, y: 40, text: '' })
    expect(board.liveCount).toBe(0)

    session.commitTextEdit('hello\nworld')
    expect(session.textEdit).toBeNull()
    const item = board.scene.items[0]
    expect(item).toMatchObject({ type: 'text', x: 30, y: 40, text: 'hello\nworld', fontSize: 20 })
    expect(item.h).toBeCloseTo(48)
    expect(item.w).toBeGreaterThan(0)
    expectUndoRedo(board, session, '[]')
  })

  it('never adds a label with nothing in it', () => {
    const { board, session } = open()
    session.setTool('text')
    press(session, [30, 40])
    session.commitTextEdit('   ')
    expect(board.liveCount).toBe(0)
    expect(board.canUndo).toBe(false)
  })

  it('edits a label clicked with the text tool, hiding it meanwhile', () => {
    const { board, session } = open(makeText('t', 'old', 0, 0, 20, '#fff'))
    const before = snapshot(board)
    session.setTool('text')
    press(session, [5, 5])
    expect(session.textEdit?.item?.id).toBe('t')
    expect(session.textEdit?.text).toBe('old')
    expect(session.hidden.has('t')).toBe(true)

    session.commitTextEdit('a much longer label')
    expect(board.get('t')).toMatchObject({ text: 'a much longer label' })
    expect(board.get('t')!.w).toBeGreaterThan(JSON.parse(before)[0].w)
    expect(session.hidden.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('edits on a double-click in select, and only for what holds text', () => {
    const { session } = open(makeText('t', 'old', 0, 0, 20, '#fff'), makeImage('i', 'images/a.png', 200, 0, 100, 100))
    session.editTextAt(5, 5)
    expect(session.textEdit?.item?.id).toBe('t')
    session.cancelTextEdit()
    session.editTextAt(250, 50)
    expect(session.textEdit).toBeNull()
  })

  it('removes a label that was emptied, undoably', () => {
    const { board, session } = open(makeText('t', 'old', 0, 0, 20, '#fff'))
    const before = snapshot(board)
    session.editTextAt(5, 5)
    session.commitTextEdit('')
    expect(board.liveCount).toBe(0)
    expect(session.hidden.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('leaves the label as it was when cancelled or unchanged', () => {
    const { board, session } = open(makeText('t', 'old', 0, 0, 20, '#fff'))
    session.editTextAt(5, 5)
    session.cancelTextEdit()
    expect(session.hidden.size).toBe(0)
    session.editTextAt(5, 5)
    session.commitTextEdit('old')
    expect(board.canUndo).toBe(false)
  })

  it('holds back undo while typing', () => {
    const { board, session } = open(rect('r', 200, 0))
    session.deleteSelection()
    session.setSelection(['r'])
    session.deleteSelection()
    session.setTool('text')
    press(session, [5, 5])
    session.undo()
    expect(board.liveCount).toBe(0)
    session.cancelTextEdit()
    session.undo()
    expect(board.liveCount).toBe(1)
  })

  it('commits what was typed when the tool changes', () => {
    const { board, session } = open()
    session.setTool('text')
    press(session, [0, 0])
    session.textEdit!.text = 'typed'
    session.setTool('pen')
    expect(board.scene.items[0]).toMatchObject({ text: 'typed' })
  })
})

describe('text in a shape', () => {
  const LONG = Array.from({ length: 40 }, () => 'word').join(' ')
  const fields = (session: BoardSession) => session.styleSettings().settings.map((setting) => setting.field)
  // What the overlay shows in the board's place.
  const shown = (session: BoardSession) => (session as unknown as { preview: { items: BoardItem[] } | null }).preview?.items[0]

  it('is written on a double-click, keeping the shape on show while it is', () => {
    const { session } = open(rect('r', 0, 0, 200, 100))
    session.editTextAt(50, 50)
    expect(session.textEdit?.shape?.id).toBe('r')
    expect(session.hidden.has('r')).toBe(true)
    expect(shown(session)).toMatchObject({ id: 'r', w: 200, h: 100 })
  })

  it('is written with the text tool too', () => {
    const { session } = open(rect('r', 0, 0, 200, 100))
    session.setTool('text')
    press(session, [50, 50])
    expect(session.textEdit?.shape?.id).toBe('r')
  })

  it('is written on Enter with one shape selected', () => {
    const { session } = open(rect('r', 0, 0, 200, 100), rect('q', 300, 0))
    session.setSelection(['r', 'q'])
    expect(session.editSelection()).toBe(false)
    session.setSelection(['r'])
    expect(session.editSelection()).toBe(true)
    expect(session.textEdit?.shape?.id).toBe('r')
  })

  it('grows the shape while it is typed', () => {
    const { session } = open(rect('r', 0, 0, 200, 100))
    session.editTextAt(50, 50)
    session.setEditText(LONG)
    expect(shown(session)!.h).toBeGreaterThan(100)
    expect(shown(session)!.text).toBeUndefined() // the editor shows it instead
  })

  it('goes in as one undoable change', () => {
    const { board, session } = open(rect('r', 0, 0, 200, 100))
    const before = snapshot(board)
    session.editTextAt(50, 50)
    session.commitTextEdit('hello')
    expect(board.get('r')).toMatchObject({ text: 'hello', h: 100 })
    expect(session.hidden.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('keeps the shape when emptied', () => {
    const { board, session } = open(rect('r', 0, 0, 200, 100))
    session.editTextAt(50, 50)
    session.commitTextEdit(LONG)
    session.editTextAt(50, 50)
    session.commitTextEdit('  ')
    expect(board.liveCount).toBe(1)
    expect(board.get('r')).toMatchObject({ h: 100 })
    expect(board.get('r')!.text).toBeUndefined()
  })

  it('changes nothing when cancelled, or left as it was', () => {
    const { board, session } = open(rect('r', 0, 0, 200, 100))
    const before = snapshot(board)
    session.editTextAt(50, 50)
    session.setEditText('typed')
    session.cancelTextEdit()
    session.editTextAt(50, 50)
    session.commitTextEdit('')
    expect(snapshot(board)).toBe(before)
    expect(board.canUndo).toBe(false)
  })

  it('shows its size and colour settings only for a shape with text', () => {
    const { session } = open(rect('r', 0, 0, 200, 100), withShapeText(rect('t', 300, 0, 200, 100), 'hi'))
    session.setSelection(['r'])
    expect(fields(session)).not.toContain('fontSize')
    expect(fields(session)).not.toContain('textColor')
    session.setSelection(['t'])
    expect(fields(session)).toEqual(expect.arrayContaining(['fontSize', 'textColor']))
    session.setSelection([])
    session.editTextAt(50, 50)
    expect(fields(session)).toEqual(expect.arrayContaining(['fontSize', 'textColor']))
  })

  it('takes a new size and colour while it is written', () => {
    const { board, session } = open(rect('r', 0, 0, 200, 100))
    session.editTextAt(50, 50)
    session.setStyle({ fontSize: 30, textColor: '#ff0000' })
    expect(session.styleSettings().values).toMatchObject({ fontSize: 30, textColor: '#ff0000' })
    session.commitTextEdit('hello')
    expect(board.get('r')).toMatchObject({ text: 'hello', fontSize: 30, textColor: '#ff0000' })
  })
})

describe('handles', () => {
  it('shows a box for one item, following its rotation', () => {
    const { session } = open({ ...rect('a', 10, 20, 30, 40), rotation: 45 })
    expect(session.handleTarget()).toBeNull()
    session.setSelection(['a'])
    expect(session.handleTarget()).toEqual({ kind: 'box', x: 10, y: 20, w: 30, h: 40, rotation: 45, keepRatio: false, rotatable: true, resizable: true })
  })

  it('keeps the ratio of text, whose one font size can only scale evenly', () => {
    const { session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    session.setSelection(['t'])
    expect(session.handleTarget()).toMatchObject({ keepRatio: true })
  })

  it('shows the two ends of one connector, but a box around a group with one in it', () => {
    const line = makeConnector('l', 'line', 0, 0, 100, 50, STYLE)
    const { session } = open(line, rect('a', 200, 0))
    session.setSelection(['l'])
    expect(session.handleTarget()).toEqual({ kind: 'ends', x0: 0, y0: 0, x1: 100, y1: 50 })
    session.selectAll()
    expect(session.handleTarget()).toMatchObject({ kind: 'box', x: 0, y: 0, w: 300, h: 100, rotation: 0 })
  })

  it('shows none outside the select tool or while typing', () => {
    const { session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    session.setSelection(['t'])
    session.editTextAt(5, 5)
    expect(session.handleTarget()).toBeNull()
    session.cancelTextEdit()
    session.setSelection(['t'])
    session.setTool('pen')
    expect(session.handleTarget()).toBeNull()
    expect(session.selection.size).toBe(0)
  })

  it('follows a drag', () => {
    const { session } = open(rect('a'))
    session.pointerDown(at(50, 0))
    session.pointerMove(at(60, 20))
    expect(session.handleTarget()).toMatchObject({ x: 10, y: 20 })
    expect(host.handlesChanged).toHaveBeenCalled()
    session.pointerUp(at(60, 20))
    expect(session.handleTarget()).toMatchObject({ x: 10, y: 20 })
  })

  const DOUBLE = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }
  const TURN_90 = { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 }

  it('bakes a resize into a box as one undo', () => {
    const { board, session } = open(rect('a', 10, 10, 100, 50))
    const before = snapshot(board)
    session.setSelection(['a'])
    session.beginTransform()
    expect(session.hidden.has('a')).toBe(true)
    session.previewTransform(DOUBLE)
    expect(board.get('a')!.w).toBe(100)
    session.endTransform(DOUBLE)

    expect(board.get('a')).toMatchObject({ x: 20, y: 20, w: 200, h: 100 })
    expect(session.hidden.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('bakes a rotation about the matrix origin into a box', () => {
    const { board, session } = open(rect('a', 0, 0, 100, 50))
    session.setSelection(['a'])
    session.beginTransform()
    session.endTransform(TURN_90)
    // The centre (50, 25) goes to (-25, 50), and the size stays with the item.
    expect(board.get('a')).toMatchObject({ x: -75, y: 25, w: 100, h: 50, rotation: 90 })
  })

  it('removes a rotation turned back to nothing', () => {
    const { board, session } = open({ ...rect('a'), rotation: 90 })
    session.setSelection(['a'])
    session.beginTransform()
    session.endTransform({ a: 0, b: -1, c: 1, d: 0, e: 0, f: 0 })
    expect(board.get('a')!.rotation).toBeUndefined()
  })

  it('bakes a transform into a stroke\'s points', () => {
    const { board, session } = open(makePen('p', [0, 0, 10, 0, 10, 20], STYLE))
    const before = snapshot(board)
    session.setSelection(['p'])
    session.beginTransform()
    session.endTransform(DOUBLE)
    const item = board.get('p')!
    expect(Array.from(decodePoints(item.pts as EncodedPoints))).toEqual([0, 0, 20, 0, 20, 40])
    expect(item).toMatchObject({ x: 0, y: 0, w: 20, h: 40, strokeWidth: 2 })
    expectUndoRedo(board, session, before)
  })

  it('bakes a transform into a connector in a group', () => {
    const { board, session } = open(makeConnector('l', 'arrow', 10, 0, 20, 0, STYLE), rect('r'))
    session.selectAll()
    session.beginTransform()
    session.endTransform(TURN_90)
    expect(board.get('l')).toMatchObject({ points: [0, 10, 0, 20], x: 0, y: 10, w: 0, h: 10 })
    expect(board.get('l')!.rotation).toBeUndefined()
  })

  it('scales a label\'s font size', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    session.setSelection(['t'])
    session.beginTransform()
    session.endTransform(DOUBLE)
    expect(board.get('t')!.fontSize).toBe(40)
  })

  it('moves one end of a connector, as one undo', () => {
    const { board, session } = open(makeConnector('l', 'line', 0, 0, 100, 100, STYLE))
    const before = snapshot(board)
    session.setSelection(['l'])
    session.beginEndDrag()
    session.previewEnd('end', 50, 200)
    expect(board.get('l')!.points).toEqual([0, 0, 100, 100])
    session.finishEnd('end', 50, 200)
    expect(board.get('l')).toMatchObject({ points: [0, 0, 50, 200], x: 0, y: 0, w: 50, h: 200 })
    expect(session.hidden.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('leaves everything as it was when a handle drag is cancelled', () => {
    const { board, session } = open(rect('a', 10, 10, 100, 50), makeConnector('l', 'line', 0, 0, 100, 100, STYLE))
    const before = snapshot(board)

    session.setSelection(['a'])
    session.beginTransform()
    session.previewTransform(DOUBLE)
    session.cancelHandleDrag()
    expect(session.handleTarget()).toMatchObject({ x: 10, y: 10, w: 100, h: 50 })

    session.setSelection(['l'])
    session.beginEndDrag()
    session.previewEnd('end', 50, 200)
    session.cancelHandleDrag()
    expect(session.handleTarget()).toMatchObject({ x1: 100, y1: 100 })

    expect(session.busy).toBe(false)
    expect(session.hidden.size).toBe(0)
    expect(snapshot(board)).toEqual(before)
    expect(board.canUndo).toBe(false)
  })

  it('holds back undo while a handle is dragged', () => {
    const { board, session } = open(rect('a'))
    session.setSelection(['a'])
    session.deleteSelection()
    session.undo()
    session.setSelection(['a'])
    session.beginTransform()
    expect(session.busy).toBe(true)
    session.undo()
    session.endTransform(DOUBLE)
    expect(board.get('a')!.w).toBe(200)
  })
})

describe('commands', () => {
  it('deletes the selection, undoably', () => {
    const { board, session } = open(rect('a'), rect('b'), rect('c'))
    const before = snapshot(board)
    session.setSelection(['a', 'c'])
    session.deleteSelection()
    expect(ids(board)).toEqual(['b'])
    expect(session.selection.size).toBe(0)
    expectUndoRedo(board, session, before)
  })

  it('does nothing to delete with no selection', () => {
    const { board, session } = open(rect('a'))
    session.deleteSelection()
    expect(board.canUndo).toBe(false)
  })

  it('selects everything, switching to the select tool', () => {
    const { session } = open(rect('a'), rect('b'))
    session.setTool('pen')
    session.selectAll()
    expect(session.toolName).toBe('select')
    expect(session.selection.size).toBe(2)
  })

  it('duplicates on top, keeping order, and selects the copies', () => {
    const { board, session } = open(rect('a'), rect('other', 300, 0), rect('b', 0, 200))
    const before = snapshot(board)
    session.setSelection(['b', 'a'])
    session.duplicate()

    const items = board.scene.items
    expect(items).toHaveLength(5)
    expect(items[3]).toMatchObject({ x: 20, y: 20 })
    expect(items[4]).toMatchObject({ x: 20, y: 220 })
    expect(new Set(items.map((item) => item.id)).size).toBe(5)
    expect([...session.selection].sort()).toEqual([items[3].id, items[4].id].sort())
    expectUndoRedo(board, session, before)
  })

  it('offsets a duplicate by the same distance on screen at any zoom', () => {
    zoom = 2
    const { board, session } = open(rect('a'))
    session.setSelection(['a'])
    session.duplicate()
    expect(board.scene.items[1]).toMatchObject({ x: 10, y: 10 })
  })

  it('copies a stroke with its points', () => {
    const { board, session } = open(makePen('p', [0, 0, 10, 10], STYLE))
    session.setSelection(['p'])
    session.duplicate()
    const copy = board.scene.items[1]
    expect(Array.from(decodePoints(copy.pts as EncodedPoints))).toEqual([20, 20, 30, 30])
  })

  it('pastes centred on a point, as often as asked', () => {
    const { board, session } = open(rect('a', 0, 0, 100, 100))
    expect(session.paste(0, 0)).toBe(false)
    session.setSelection(['a'])
    expect(session.copy()).toBe(true)
    session.paste(500, 500)
    session.paste(800, 500)
    const items = board.scene.items
    expect(items[1]).toMatchObject({ x: 450, y: 450 })
    expect(items[2]).toMatchObject({ x: 750, y: 450 })
    expect(items[1].id).not.toBe(items[2].id)
    expect([...session.selection]).toEqual([items[2].id])
  })

  it('cuts, and can paste what was cut', () => {
    const { board, session } = open(rect('a'))
    session.setSelection(['a'])
    expect(session.cut()).toBe(true)
    expect(board.liveCount).toBe(0)
    session.paste(50, 50)
    expect(board.scene.items[0]).toMatchObject({ x: 0, y: 0 })
    expect(board.scene.items[0].id).not.toBe('a')
  })

  it('copies nothing with no selection', () => {
    const { session } = open(rect('a'))
    expect(session.copy()).toBe(false)
    expect(session.cut()).toBe(false)
  })

  it('reorders from the session, undoably', () => {
    const { board, session } = open(rect('a'), rect('b'), rect('c'))
    const before = snapshot(board)
    session.setSelection(['a'])
    session.bringToFront()
    expect(ids(board)).toEqual(['b', 'c', 'a'])
    expectUndoRedo(board, session, before)
  })

  it('clears the board, undoably', () => {
    const { board, session } = open(rect('a'), rect('b'))
    const before = snapshot(board)
    session.clearBoard()
    expect(board.liveCount).toBe(0)
    expectUndoRedo(board, session, before)
  })
})

describe('style', () => {
  it('sets what is next to be drawn', () => {
    const { board, session } = open()
    session.setTool('rect')
    session.setStyle({ stroke: '#123456', strokeWidth: 8, lineStyle: 'dashed' })
    press(session, [0, 0], [50, 50])
    expect(board.scene.items[0]).toMatchObject({ stroke: '#123456', strokeWidth: 8, lineStyle: 'dashed' })
  })

  it('restyles the selection in one undo, and shows its style', () => {
    const { board, session } = open(rect('a'), rect('b'), rect('c'))
    const before = snapshot(board)
    session.setSelection(['a', 'b'])
    session.setStyle({ stroke: '#123456' })
    expect(board.get('a')!.stroke).toBe('#123456')
    expect(board.get('b')!.stroke).toBe('#123456')
    expect(board.get('c')!.stroke).toBe('#fff')
    expect(session.styleSettings().values.stroke).toBe('#123456')
    expectUndoRedo(board, session, before)
  })

  it('records nothing when the style is already that', () => {
    const { board, session } = open(rect('a'))
    session.setSelection(['a'])
    session.setStyle({ stroke: '#fff' })
    expect(board.canUndo).toBe(false)
  })

  it('gives images only a border colour', () => {
    const { board, session } = open({ id: 'i', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'a.jpg' })
    session.setSelection(['i'])
    session.setStyle({ stroke: '#123456', strokeWidth: 8, lineStyle: 'dashed', fill: '#fff' })
    expect(board.get('i')).toMatchObject({ stroke: '#123456' })
    expect(board.get('i')!.strokeWidth).toBeUndefined()
    expect(board.get('i')!.lineStyle).toBeUndefined()
    expect(board.get('i')!.fill).toBeUndefined()
  })

  it('keeps each group\'s next style apart', () => {
    const { board, session } = open()
    session.setTool('rect')
    session.setStyle({ stroke: '#123456', strokeWidth: 8 })
    session.setTool('ellipse')
    expect(session.styleSettings().values.stroke).toBe('#123456')
    session.setTool('arrow')
    expect(session.styleSettings().values).toMatchObject({ stroke: STYLE.stroke, strokeWidth: STYLE.strokeWidth })
    press(session, [0, 0], [50, 50])
    expect(board.scene.items[0]).toMatchObject({ stroke: STYLE.stroke, strokeWidth: STYLE.strokeWidth })
  })

  it('remembers a selected item\'s style for its own group only', () => {
    const { session } = open(rect('a'))
    session.setSelection(['a'])
    session.setStyle({ stroke: '#123456' })
    expect(session.styles.shape.stroke).toBe('#123456')
    expect(session.styles.pen.stroke).toBe(STYLE.stroke)
  })

  it('shows settings by tool, and none where nothing can be styled', () => {
    const { session } = open()
    const fields = () => session.styleSettings().settings.map((setting) => setting.field)
    expect(fields()).toEqual([])
    session.setTool('eraser')
    expect(fields()).toEqual([])
    for (const tool of ['rect', 'star'] as ToolName[]) {
      session.setTool(tool)
      expect(fields()).toEqual(['stroke', 'fill', 'strokeWidth', 'lineStyle'])
    }
    for (const tool of ['arrow', 'line', 'pen'] as ToolName[]) {
      session.setTool(tool)
      expect(fields()).toEqual(['stroke', 'strokeWidth', 'lineStyle'])
    }
    session.setTool('text')
    expect(fields()).toEqual(['stroke', 'fontSize'])
  })

  it('shows only what a mixed selection shares', () => {
    const image = { id: 'i', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'a.jpg' }
    const { session } = open(rect('a'), makePen('p', [0, 0, 100, 0], STYLE), makeText('t', 'hi', 0, 0, 20, '#fff'), image)
    const fields = (...selected: string[]) => {
      session.setSelection(selected)
      return session.styleSettings().settings.map((setting) => setting.field)
    }
    expect(fields('a')).toEqual(['stroke', 'fill', 'strokeWidth', 'lineStyle'])
    expect(fields('a', 'p')).toEqual(['stroke', 'strokeWidth', 'lineStyle'])
    expect(fields('a', 't')).toEqual(['stroke'])
    expect(fields('i')).toEqual(['stroke', 'corners'])
    // An image's border isn't a shape's line color, though both are kept in `stroke`.
    expect(fields('a', 'i')).toEqual([])
  })

  it('rounds image corners until they are set square, each in one undo', () => {
    const image = { id: 'i', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'a.jpg' }
    const { board, session } = open(image)
    session.setSelection(['i'])
    expect(session.styleSettings().values.corners).toBe('rounded')

    session.setStyle({ corners: 'square' })
    expect(board.get('i')!.corners).toBe('square')
    expect(session.styleSettings().values.corners).toBe('square')
    session.undo()
    expect(board.get('i')!.corners).toBeUndefined()
  })

  it('gives images no border until one is picked, and takes it off again', () => {
    const image = { id: 'i', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'a.jpg' }
    const { board, session } = open(image)
    session.setSelection(['i'])
    const [border] = session.styleSettings().settings
    expect(border.label).toBe('editorWhiteboard.styles.border')
    expect(border.options).toContain(null)
    expect(session.styleSettings().values.stroke).toBeNull()

    session.setStyle({ stroke: '#123456' })
    expect(board.get('i')!.stroke).toBe('#123456')
    expect(session.styleSettings().values.stroke).toBe('#123456')
    session.setStyle({ stroke: null as unknown as string })
    expect(board.get('i')!.stroke).toBeNull()
    session.undo()
    expect(board.get('i')!.stroke).toBe('#123456')
  })

  it('never gives an item a setting its group does not have', () => {
    const { board, session } = open(rect('a'), makeText('t', 'hi', 0, 0, 20, '#fff'))
    session.setSelection(['a', 't'])
    session.setStyle({ stroke: '#123456', strokeWidth: 8 })
    expect(board.get('t')!.stroke).toBe('#123456')
    expect(board.get('t')!.strokeWidth).toBeUndefined()
    expect(session.styles.text).toEqual({ stroke: '#123456', fontSize: 20 })
    expect(board.get('a')).toMatchObject({ stroke: '#123456', strokeWidth: 8 })
  })

  it('shows an item without a field as it is drawn', () => {
    const { session } = open({ id: 'a', type: 'rect', x: 0, y: 0, w: 10, h: 10 })
    session.setSelection(['a'])
    expect(session.styleSettings().values).toEqual({ stroke: '#888888', fill: null, strokeWidth: 2, lineStyle: 'solid' })
  })

  it('draws shapes unfilled until a fill is picked', () => {
    const board = new Board({ version: 1, settings: {}, items: [] } as unknown as Scene)
    const session = new BoardSession(board, host)
    session.setTool('rect')
    expect(session.styleSettings().values.fill).toBeNull()
    press(session, [0, 0], [50, 50])
    expect(board.scene.items[0].fill).toBeNull()

    session.setStyle({ fill: '#123456' })
    expect(session.styleSettings().values.fill).toBe('#123456')
    press(session, [100, 0], [150, 50])
    expect(board.scene.items[1].fill).toBe('#123456')
    expect(board.scene.items[0].fill).toBeNull()
  })

  it('fills a selected shape and takes the fill off again, each in one undo', () => {
    const { board, session } = open(rect('a'))
    const before = snapshot(board)
    session.setSelection(['a'])
    session.setStyle({ fill: '#123456' })
    expect(board.get('a')!.fill).toBe('#123456')
    expectUndoRedo(board, session, before)

    session.setStyle({ fill: null })
    expect(board.get('a')!.fill).toBeNull()
    session.undo()
    expect(board.get('a')!.fill).toBe('#123456')
  })

  it('records nothing when an unfilled shape is set to no fill', () => {
    const { board, session } = open(rect('a'))
    session.setSelection(['a'])
    expect(board.get('a')!.fill).toBeUndefined()
    session.setStyle({ fill: null })
    expect(board.canUndo).toBe(false)
  })

  it('only fills shapes', () => {
    const arrow = makeConnector('c', 'arrow', 0, 0, 50, 50, STYLE)
    const { board, session } = open(rect('a'), arrow, makePen('p', [0, 0, 100, 0], STYLE))
    session.setSelection(['a', 'c', 'p'])
    session.setStyle({ fill: '#123456' })
    expect(board.get('a')!.fill).toBe('#123456')
    expect(board.get('c')!.fill).toBeUndefined()
    expect(board.get('p')!.fill).toBeUndefined()
  })

  it('colours new text while it is being typed', () => {
    const { board, session } = open()
    session.setTool('text')
    press(session, [10, 10])
    session.setStyle({ stroke: '#123456' })
    expect(session.styleSettings().values.stroke).toBe('#123456')
    session.commitTextEdit('hello')
    expect(board.scene.items[0].stroke).toBe('#123456')
    expect(session.styles.text.stroke).toBe('#123456')
  })

  it('colours existing text while it is being edited, in one undo', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    const before = snapshot(board)
    session.editTextAt(5, 5)
    const { settings, values } = session.styleSettings()
    expect(settings.map((setting) => setting.field)).toEqual(['stroke', 'fontSize'])
    expect(values.stroke).toBe('#fff')
    session.setStyle({ stroke: '#123456' })
    expect(board.get('t')!.stroke).toBe('#fff')
    session.commitTextEdit('hi')
    expect(board.get('t')!.stroke).toBe('#123456')
    expectUndoRedo(board, session, before)
  })

  it('drops a colour change when the edit is cancelled', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    session.editTextAt(5, 5)
    session.setStyle({ stroke: '#123456' })
    session.cancelTextEdit()
    expect(board.get('t')!.stroke).toBe('#fff')
    expect(board.canUndo).toBe(false)
  })

  it('grows a stroke\'s painted area with its width', () => {
    const { board, session } = open(makePen('p', [0, 0, 100, 0], STYLE))
    session.setSelection(['p'])
    session.setStyle({ strokeWidth: 20 })
    expect(itemBounds(board.get('p')!)).toMatchObject({ y0: -10, y1: 10 })
    expect(hitTestItem(board.get('p')!, 50, 8, 0)).toBe(true)
  })
})

describe('font size', () => {
  const sticky = (id: string, text = '') => ({ ...makeStickyNote(id, text, 0, 0, '#f2d675', 0), x: 0, y: 200 })

  it('sizes a selected label and measures it again, in one undo', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    const before = snapshot(board)
    const { w, h } = board.get('t')!
    session.setSelection(['t'])
    session.setStyle({ fontSize: 40 })
    expect(board.get('t')).toMatchObject({ fontSize: 40, w: w * 2, h: h * 2 })
    expectUndoRedo(board, session, before)
  })

  it('starts new labels and sticky notes at the default size', () => {
    const { board, session } = open()
    session.setTool('text')
    press(session, [10, 10])
    expect(session.styleSettings().values.fontSize).toBe(20)
    session.commitTextEdit('hello')
    session.setTool('stickyNote')
    press(session, [300, 300])
    session.commitTextEdit('')
    expect(board.scene.items.map((item) => item.fontSize)).toEqual([20, 15])
  })

  it('remembers the last size for the next label and the next sticky note', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'), sticky('s'))
    session.setSelection(['t'])
    session.setStyle({ fontSize: 48 })
    session.setSelection(['s'])
    session.setStyle({ fontSize: 24 })

    session.setTool('text')
    press(session, [10, 400])
    session.commitTextEdit('next')
    session.setTool('stickyNote')
    press(session, [400, 400])
    session.commitTextEdit('')
    expect(board.scene.items.slice(2).map((item) => item.fontSize)).toEqual([48, 24])
  })

  it('sets the remembered size from the toolbar with nothing selected', () => {
    const { board, session } = open()
    session.setTool('text')
    session.setStyle({ fontSize: 32 })
    press(session, [10, 10])
    session.commitTextEdit('hello')
    expect(board.scene.items[0].fontSize).toBe(32)
  })

  it('grows a sticky note to fit bigger text, keeping the height it was given', () => {
    const text = 'quite a lot of words to wrap over several lines on the paper'
    const { board, session } = open(sticky('s', text))
    const { h, minH } = board.get('s')!
    session.setSelection(['s'])
    session.setStyle({ fontSize: 30 })
    expect(board.get('s')).toMatchObject({ fontSize: 30, minH })
    expect(board.get('s')!.h).toBeGreaterThan(h)
    session.setStyle({ fontSize: 15 })
    expect(board.get('s')!.h).toBe(h)
  })

  it('reads a sticky note saved without a size as the default one', () => {
    const old: BoardItem = sticky('s')
    delete old.fontSize
    const { session } = open(old)
    session.setSelection(['s'])
    expect(session.styleSettings().values.fontSize).toBe(15)
  })

  it('keeps each kind within its own range, and a mixed selection within both', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'), sticky('s'))
    session.setSelection(['t'])
    session.setStyle({ fontSize: 500 })
    expect(board.get('t')!.fontSize).toBe(96)

    session.setSelection(['t', 's'])
    const setting = session.styleSettings().settings.find((own) => own.field === 'fontSize')
    expect(setting?.range).toEqual({ min: 10, max: 40 })
    session.setStyle({ fontSize: 30 })
    expect([board.get('t')!.fontSize, board.get('s')!.fontSize]).toEqual([30, 30])
  })

  it('has no font size for a selection with anything other than text in it', () => {
    const { session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'), rect('a'))
    session.setSelection(['t', 'a'])
    expect(session.styleSettings().settings.map((setting) => setting.field)).not.toContain('fontSize')
  })

  it('previews a size on the overlay, and lands it as one edit', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    const before = snapshot(board)
    session.setSelection(['t'])
    session.previewStyle({ fontSize: 30 })
    session.previewStyle({ fontSize: 36 })
    expect(snapshot(board)).toBe(before)
    expect(board.canUndo).toBe(false)
    expect(session.hidden.has('t')).toBe(true)
    expect(session.styles.text.fontSize).toBe(20)

    session.setStyle({ fontSize: 36 })
    expect(board.get('t')!.fontSize).toBe(36)
    expect(session.hidden.size).toBe(0)
    expect(session.styles.text.fontSize).toBe(36)
    expectUndoRedo(board, session, before)
  })

  it('sizes text while it is being typed, in one undo with the typing', () => {
    const { board, session } = open(makeText('t', 'hi', 0, 0, 20, '#fff'))
    const before = snapshot(board)
    session.editTextAt(5, 5)
    session.previewStyle({ fontSize: 28 })
    expect(session.textEdit?.fontSize).toBe(28)
    expect(session.styleSettings().values).toMatchObject({ stroke: '#fff', fontSize: 28 })
    session.setStyle({ fontSize: 32 })
    expect(board.get('t')!.fontSize).toBe(20)
    session.commitTextEdit('hi there')
    expect(board.get('t')).toMatchObject({ fontSize: 32, text: 'hi there' })
    expect(board.get('t')!.h).toBeCloseTo(32 * 1.2)
    expectUndoRedo(board, session, before)
  })

  it('sizes a sticky note while it is being written on', () => {
    const { board, session } = open(sticky('s'))
    session.beginTextEdit(board.get('s')!)
    session.setStyle({ fontSize: 22 })
    session.commitTextEdit('')
    expect(board.get('s')!.fontSize).toBe(22)
  })
})

describe('images', () => {
  const IMAGE = { src: 'a.webp', x: 10, y: 20, w: 300, h: 200 }

  it('adds on top and selects them, as one undo, with only the filename on the item', () => {
    const { board, session } = open(rect('below'))
    const before = snapshot(board)
    session.addImages([IMAGE, { ...IMAGE, src: 'b.webp', x: 400 }])

    const items = board.scene.items
    expect(items).toHaveLength(3)
    expect(items[1]).toMatchObject({ type: 'image', src: 'a.webp', x: 10, y: 20, w: 300, h: 200 })
    expect(items[2]).toMatchObject({ src: 'b.webp', x: 400 })
    expect([...session.selection].sort()).toEqual([items[1].id, items[2].id].sort())
    expectUndoRedo(board, session, before)
  })

  it('switches to the select tool, so the new image can be moved straight away', () => {
    const { session } = open()
    session.setTool('pen')
    session.addImages([IMAGE])
    expect(session.toolName).toBe('select')
    expect(session.handleTarget()).toMatchObject({ kind: 'box', keepRatio: true })
  })

  it('leaves a press alone if one began while the files were saving', () => {
    const { board, session } = open()
    session.setTool('pen')
    session.pointerDown(at(0, 0))
    session.pointerMove(at(10, 10))
    session.addImages([IMAGE])
    session.pointerUp(at(20, 20))
    expect(board.liveCount).toBe(2)
    expect(session.toolName).toBe('pen')
  })

  it('does nothing with no images', () => {
    const { board, session } = open()
    session.addImages([])
    expect(board.canUndo).toBe(false)
  })

  it('shares the file between copies', () => {
    const { board, session } = open()
    session.addImages([IMAGE])
    session.duplicate()
    expect(board.scene.items.map((item) => item.src)).toEqual(['a.webp', 'a.webp'])
    expect(board.scene.items[0].id).not.toBe(board.scene.items[1].id)
  })

  it('moves, resizes and rotates like any box', () => {
    const { board, session } = open()
    session.addImages([IMAGE])
    press(session, [100, 100], [110, 120])
    expect(board.scene.items[0]).toMatchObject({ x: 20, y: 40 })
    session.beginTransform()
    session.endTransform({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 })
    expect(board.scene.items[0]).toMatchObject({ x: 40, y: 80, w: 600, h: 400, src: 'a.webp' })
  })

  it('brings a deleted image back on undo, with its file named again', () => {
    const { board, session } = open()
    session.addImages([IMAGE])
    session.deleteSelection()
    expect(board.liveCount).toBe(0)
    session.undo()
    expect(board.scene.items[0]).toMatchObject({ src: 'a.webp' })
  })
})

describe('at the target size', () => {
  it('stays fast enough to use', () => {
    const items = Array.from({ length: 50000 }, (_, i) => rect(`i${i}`, (i % 250) * 300, Math.floor(i / 250) * 300))
    const { board, session } = open(...items)

    let start = performance.now()
    press(session, [50, 0], [90, 40])
    expect(board.get('i0')!.x).toBe(40)
    session.undo()
    expect(performance.now() - start).toBeLessThan(200)

    start = performance.now()
    session.setSelection(['i25000'])
    session.bringToFront()
    session.deleteSelection()
    session.undo()
    expect(performance.now() - start).toBeLessThan(200)
    expect(board.liveCount).toBe(50000)
  })
})

describe('arrows between items', () => {
  const twoRects = () => open(rect('a'), rect('b', 300))
  const lastItem = (board: Board) => board.scene.items[board.scene.items.length - 1]

  // Draws an arrow from the right of `a` to the left of `b`.
  function connected() {
    const { board, session } = twoRects()
    session.setTool('arrow')
    press(session, [102, 48], [200, 50], [298, 52])
    session.setTool('select')
    return { board, session, arrow: () => board.get(lastItem(board).id)!, arrowId: lastItem(board).id }
  }

  it('attaches both ends to the anchors they are dropped near', () => {
    const { arrow } = connected()
    expect(connectorEnds(arrow())).toEqual([100, 50, 300, 50])
    expect(linkOf(arrow(), 'start')).toEqual({ id: 'a', anchor: 'right' })
    expect(linkOf(arrow(), 'end')).toEqual({ id: 'b', anchor: 'left' })
  })

  it('leaves ends free away from any anchor', () => {
    const { board, session } = twoRects()
    session.setTool('arrow')
    press(session, [150, 200], [250, 300])
    const arrow = lastItem(board)
    expect(connectorEnds(arrow)).toEqual([150, 200, 250, 300])
    expect(linkOf(arrow, 'start')).toBeNull()
    expect(linkOf(arrow, 'end')).toBeNull()
  })

  it('does not attach in the middle of an item, so arrows can be drawn on a big one', () => {
    const { board, session } = open(rect('big', 0, 0, 500, 500))
    session.setTool('arrow')
    press(session, [100, 100], [300, 300])
    expect(linkOf(lastItem(board), 'start')).toBeNull()
    expect(linkOf(lastItem(board), 'end')).toBeNull()
  })

  it('does not connect an item to itself', () => {
    const { board, session } = open(rect('a'))
    session.setTool('arrow')
    press(session, [100, 50], [50, 0])
    expect(linkOf(lastItem(board), 'start')).toEqual({ id: 'a', anchor: 'right' })
    expect(linkOf(lastItem(board), 'end')).toBeNull()
  })

  it('ignores items too small on screen to aim at', () => {
    zoom = 0.05
    const { board, session } = open(rect('a'))
    session.setTool('arrow')
    press(session, [100, 50], [900, 900])
    expect(linkOf(lastItem(board), 'start')).toBeNull()
  })

  it('finds a turned item\'s anchors', () => {
    const { board, session } = open({ ...rect('a'), rotation: 90 })
    session.setTool('arrow')
    press(session, [100, 50], [300, 50])
    expect(linkOf(lastItem(board), 'start')).toEqual({ id: 'a', anchor: 'top' })
  })

  it('attaches lines as well as arrows', () => {
    const { board, session } = twoRects()
    session.setTool('line')
    press(session, [100, 50], [300, 50])
    expect(lastItem(board).type).toBe('line')
    expect(linkOf(lastItem(board), 'end')).toEqual({ id: 'b', anchor: 'left' })
  })

  it('follows a moved item, in one undo', () => {
    const { board, session, arrow } = connected()
    const before = snapshot(board)
    press(session, [350, 0], [350, 0], [450, 100])
    expect(connectorEnds(arrow())).toEqual([100, 50, 400, 150])
    expectUndoRedo(board, session, before)
  })

  it('shows the arrow following during the drag, and puts it back after', () => {
    const { board, session, arrowId } = connected()
    const before = snapshot(board)
    session.pointerDown(at(350, 0))
    session.pointerMove(at(450, 100))
    expect(session.hidden.has(arrowId)).toBe(true)
    expect(snapshot(board)).toBe(before)
    session.pointerUp(at(450, 100))
    expect(session.hidden.size).toBe(0)
  })

  it('leaves everything as it was when the drag is cancelled', () => {
    const { board, session } = connected()
    const before = snapshot(board)
    session.pointerDown(at(350, 0))
    session.pointerMove(at(450, 100))
    session.cancelPress()
    expect(snapshot(board)).toBe(before)
    expect(session.hidden.size).toBe(0)
  })

  it('keeps the arrow when both its items move together', () => {
    const { board, session, arrow, arrowId } = connected()
    session.setSelection(['a', 'b', arrowId])
    press(session, [50, 50], [50, 50], [150, 50])
    expect(connectorEnds(arrow())).toEqual([200, 50, 400, 50])
    expect(linkOf(arrow(), 'start')?.id).toBe('a')
    expect(linkOf(arrow(), 'end')?.id).toBe('b')
    expect(board.get('a')!.x).toBe(100)
  })

  it('lets go when the arrow is dragged by itself', () => {
    const { session, arrow } = connected()
    press(session, [200, 50], [200, 50], [200, 150])
    expect(connectorEnds(arrow())).toEqual([100, 150, 300, 150])
    expect(linkOf(arrow(), 'start')).toBeNull()
    expect(linkOf(arrow(), 'end')).toBeNull()
  })

  it('stays attached to an item left behind when moved with the other one', () => {
    const { session, arrow, arrowId } = connected()
    session.setSelection(['a', arrowId])
    press(session, [50, 50], [50, 50], [50, 150])
    expect(connectorEnds(arrow())).toEqual([100, 150, 300, 50])
    expect(linkOf(arrow(), 'end')?.id).toBe('b')
  })

  it('follows a resize or rotate from the handles', () => {
    const { session, arrow } = connected()
    session.setSelection(['b'])
    session.beginTransform()
    const matrix = { a: 1, b: 0, c: 0, d: 2, e: 0, f: 0 }
    session.previewTransform(matrix)
    session.endTransform(matrix)
    expect(connectorEnds(arrow())).toEqual([100, 50, 300, 100])
    expect(session.hidden.size).toBe(0)
  })

  it('follows text that changes size', () => {
    const text = makeText('t', 'hi', 300, 0, 20, '#fff')
    const { board, session } = open(rect('a'), text)
    session.setTool('arrow')
    const left = anchorPoint(text, 'left')!
    press(session, [100, 50], [left.x, left.y])
    const id = lastItem(board).id
    session.setTool('select')
    session.beginTextEdit(board.get('t')!)
    session.commitTextEdit('hi\nthere\nagain')
    const after = anchorPoint(board.get('t')!, 'left')!
    expect(after.y).toBeGreaterThan(left.y)
    expect(connectorEnds(board.get(id)!)[3]).toBeCloseTo(after.y, 0)
  })

  it('goes by the closest facing sides, whichever anchor it was dropped on', () => {
    const { board, session } = twoRects()
    session.setTool('arrow')
    press(session, [50, 100], [350, 100]) // the bottoms, which don't face each other
    const arrow = lastItem(board)
    expect(linkOf(arrow, 'start')).toEqual({ id: 'a', anchor: 'right' })
    expect(linkOf(arrow, 'end')).toEqual({ id: 'b', anchor: 'left' })
    expect(connectorEnds(arrow)).toEqual([100, 50, 300, 50])
    expect(curveOf(arrow)).not.toBeNull()
  })

  it('stays straight, on the side it was given, while attached at one end', () => {
    const { board, session } = twoRects()
    session.setTool('arrow')
    press(session, [50, 100], [50, 300])
    const arrow = lastItem(board)
    expect(linkOf(arrow, 'start')).toEqual({ id: 'a', anchor: 'bottom' })
    expect(curveOf(arrow)).toBeNull()
  })

  it('curves in the preview as soon as both ends are attached', () => {
    const { session } = twoRects()
    const shown = vi.spyOn(session, 'setPreview')
    session.setTool('arrow')
    session.pointerDown(at(102, 48))
    session.pointerMove(at(200, 200))
    expect(curveOf(shown.mock.lastCall![0]!.items[0])).toBeNull()
    session.pointerMove(at(298, 52))
    expect(curveOf(shown.mock.lastCall![0]!.items[0])).not.toBeNull()
    session.cancelPress()
  })

  it('straightens when an end is dragged off, and curves again when dropped back', () => {
    const { session, arrow } = connected()
    session.setSelection([arrow().id])
    session.beginEndDrag()
    session.finishEnd('end', 200, 300)
    expect(linkOf(arrow(), 'end')).toBeNull()
    expect(curveOf(arrow())).toBeNull()
    session.beginEndDrag()
    expect(session.previewEnd('end', 300, 50)).toEqual({ x: 300, y: 50 })
    session.finishEnd('end', 300, 50)
    expect(curveOf(arrow())).not.toBeNull()
  })

  it('shows the far end on its new side while the other end is dragged', () => {
    const { board, session } = open(rect('a'), rect('b', 300), rect('c', 0, 300))
    session.setTool('arrow')
    press(session, [102, 48], [298, 52])
    const id = lastItem(board).id
    session.setTool('select')
    session.setSelection([id])
    session.beginEndDrag()
    expect(session.previewEnd('end', 50, 298)).toEqual({ x: 50, y: 300 })
    expect(session.handleTarget()).toMatchObject({ kind: 'ends', x0: 50, y0: 100, x1: 50, y1: 300 })
    session.finishEnd('end', 50, 298)
    expect(session.handleTarget()).toMatchObject({ kind: 'ends', x0: 50, y0: 100, x1: 50, y1: 300 })
    expect(linkOf(board.get(id)!, 'start')).toEqual({ id: 'a', anchor: 'bottom' })
  })

  it('lets go and straightens when the arrow itself is dragged', () => {
    const { session, arrow } = connected()
    const shown = vi.spyOn(session, 'setPreview')
    session.setSelection([arrow().id])
    session.beginSelectionMove()
    session.moveSelectionPreview(0, 200)
    expect(curveOf(shown.mock.lastCall![0]!.items[0])).toBeNull()
    session.finishSelectionMove(0, 200)
    expect(linkOf(arrow(), 'start')).toBeNull()
    expect(curveOf(arrow())).toBeNull()
  })

  it('keeps its curve on a copy made with both of its items', () => {
    const { board, session, arrow, arrowId } = connected()
    const original = curveOf(arrow())!
    session.setSelection(['a', 'b', arrowId])
    session.duplicate()
    const copy = lastItem(board)
    expect(copy.id).not.toBe(arrowId)
    expect(curveOf(copy)).toEqual(original.map((value) => value + 20))
  })

  it('is straight on a copy made without its items', () => {
    const { board, session, arrow } = connected()
    session.setSelection([arrow().id])
    session.duplicate()
    expect(curveOf(lastItem(board))).toBeNull()
  })

  it('stays where it is when an item is deleted, and undo reconnects it', () => {
    const { board, session, arrow } = connected()
    const before = snapshot(board)
    session.setSelection(['b'])
    session.deleteSelection()
    expect(connectorEnds(arrow())).toEqual([100, 50, 300, 50])
    expect(linkOf(arrow(), 'end')).toBeNull()
    expect(linkOf(arrow(), 'start')?.id).toBe('a')
    expectUndoRedo(board, session, before)
  })

  it('lets go of an item the eraser takes', () => {
    const { session, arrow } = connected()
    session.setTool('eraser')
    press(session, [350, 0])
    expect(linkOf(arrow(), 'end')).toBeNull()
  })

  it('lets go of text that was emptied', () => {
    const text = makeText('t', 'hi', 300, 0, 20, '#fff')
    const { board, session } = open(rect('a'), text)
    session.setTool('arrow')
    const left = anchorPoint(text, 'left')!
    press(session, [100, 50], [left.x, left.y])
    const id = lastItem(board).id
    session.setTool('select')
    session.beginTextEdit(board.get('t')!)
    session.commitTextEdit('')
    expect(linkOf(board.get(id)!, 'end')).toBeNull()
  })

  it('links copies to the copies of its items', () => {
    const { board, session, arrowId } = connected()
    session.setSelection(['a', 'b', arrowId])
    session.duplicate()
    const [copyA, copyB, copyArrow] = board.scene.items.slice(3)
    expect(linkOf(copyArrow, 'start')?.id).toBe(copyA.id)
    expect(linkOf(copyArrow, 'end')?.id).toBe(copyB.id)
    expect(copyA.id).not.toBe('a')
    expect(linkOf(board.get(arrowId)!, 'start')?.id).toBe('a')
  })

  it('frees the ends of a copy whose items were not copied', () => {
    const { board, session, arrowId } = connected()
    session.setSelection([arrowId])
    session.duplicate()
    const copy = lastItem(board)
    expect(copy.id).not.toBe(arrowId)
    expect(linkOf(copy, 'start')).toBeNull()
    expect(linkOf(copy, 'end')).toBeNull()
  })

  it('snaps a dragged end to an anchor and shows it there', () => {
    const { board, session } = open(rect('a'), rect('b', 300), makeConnector('c', 'arrow', 0, 300, 100, 300, STYLE))
    session.setSelection(['c'])
    session.beginEndDrag()
    expect(session.previewEnd('end', 500, 500)).toEqual({ x: 500, y: 500 })
    expect(session.previewEnd('end', 295, 55)).toEqual({ x: 300, y: 50 })
    session.finishEnd('end', 300, 50)
    expect(connectorEnds(board.get('c')!)).toEqual([0, 300, 300, 50])
    expect(linkOf(board.get('c')!, 'end')).toEqual({ id: 'b', anchor: 'left' })
  })

  it('lets go when a linked end is dragged away', () => {
    const { session, arrow, arrowId } = connected()
    session.setSelection([arrowId])
    session.beginEndDrag()
    session.finishEnd('end', 200, 400)
    expect(connectorEnds(arrow())).toEqual([100, 50, 200, 400])
    expect(linkOf(arrow(), 'end')).toBeNull()
    expect(linkOf(arrow(), 'start')?.id).toBe('a')
  })

  it('will not drag an end onto the item the other end is on', () => {
    const { session, arrow, arrowId } = connected()
    session.setSelection([arrowId])
    session.beginEndDrag()
    session.finishEnd('end', 50, 0)
    expect(linkOf(arrow(), 'end')).toBeNull()
  })

  describe('from the select tool\'s dots', () => {
    const onRightDot = [114, 50] as [number, number]

    it('shows the dots on hover and starts an arrow from one', () => {
      const { board, session } = twoRects()
      session.pointerMove(at(50, 50))
      session.pointerMove(at(...onRightDot))
      expect(session.onOuterDot).toBe(true)
      press(session, onRightDot, [200, 50], [298, 50])
      const arrow = lastItem(board)
      expect(arrow.type).toBe('arrow')
      expect(connectorEnds(arrow)).toEqual([100, 50, 300, 50])
      expect(linkOf(arrow, 'start')).toEqual({ id: 'a', anchor: 'right' })
      expect(linkOf(arrow, 'end')).toEqual({ id: 'b', anchor: 'left' })
      expect([...session.selection]).toEqual([arrow.id])
    })

    it('attaches at the real anchor when the outline is inside the box', () => {
      const triangle = makeBoxShape('t', 'triangle', 0, 0, 100, 100, STYLE)
      const { board, session } = open(triangle)
      session.pointerMove(at(50, 50))
      session.pointerMove(at(114, 50))
      press(session, [114, 50], [300, 50])
      expect(connectorEnds(lastItem(board))).toEqual([75, 50, 300, 50])
    })

    it('makes nothing from a click on a dot', () => {
      const { board, session } = twoRects()
      session.pointerMove(at(50, 50))
      session.pointerMove(at(...onRightDot))
      press(session, onRightDot)
      expect(board.liveCount).toBe(2)
      expect(board.canUndo).toBe(false)
    })

    it('does not start one without having hovered the item', () => {
      const { board, session } = twoRects()
      press(session, onRightDot, [200, 50])
      expect(board.liveCount).toBe(2)
    })

    it('loses the dots once the pointer is away from the item', () => {
      const { session } = twoRects()
      session.pointerMove(at(50, 50))
      session.pointerMove(at(...onRightDot))
      session.pointerMove(at(200, 300))
      expect(session.onOuterDot).toBe(false)
      expect(session.outerDotAnchor(...onRightDot)).toBeNull()
    })

    it('shows none for a group', () => {
      const { session } = twoRects()
      session.setSelection(['a', 'b'])
      session.pointerMove(at(50, 50))
      expect(session.outerDotAnchor(...onRightDot)).toBeNull()
    })

    it('has none on pens or connectors', () => {
      const { session } = open(makeConnector('c', 'arrow', 0, 0, 100, 0, STYLE))
      session.pointerMove(at(50, 0))
      expect(session.outerDotAnchor(50, -14)).toBeNull()
    })

    it('keeps its size on screen when zoomed', () => {
      zoom = 2
      const { session } = twoRects()
      session.pointerMove(at(50, 50))
      expect(session.outerDotAnchor(107, 50)).not.toBeNull()
      expect(session.outerDotAnchor(114, 50)).toBeNull()
    })

    it('throws the arrow away on cancel', () => {
      const { board, session } = twoRects()
      session.pointerMove(at(50, 50))
      session.pointerMove(at(...onRightDot))
      session.pointerDown(at(...onRightDot))
      session.pointerMove(at(200, 50))
      session.cancelPress()
      expect(board.liveCount).toBe(2)
    })
  })
})

describe('sticky note', () => {
  function place(session: BoardSession, x = 100, y = 100) {
    session.setTool('stickyNote')
    press(session, [x, y])
  }

  it('opens for writing where it was clicked, with the Select tool back', () => {
    const { board, session } = open()
    place(session)
    expect(session.toolName).toBe('select')
    expect(session.textEdit?.stickyNote).toMatchObject({ w: 180 })
    expect(session.textEdit).toMatchObject({ x: 10, y: 32, color: '#f2d675' })
    expect(board.liveCount).toBe(0)
  })

  it('starts out with a random colour for new notes', () => {
    const board = new Board({ version: 1, settings: {}, items: [] } as Scene)
    expect(new BoardSession(board, host).styles.stickyNote.fill).toBe(RANDOM_COLOR)
  })

  it('offers a random colour for new notes only, and picks a different one each time', () => {
    const { board, session } = open()
    session.setTool('stickyNote')
    expect(session.styleSettings().settings[0].options).toContain(RANDOM_COLOR)
    session.setStyle({ fill: RANDOM_COLOR })

    const fills: string[] = []
    for (let i = 0; i < 6; i++) {
      const next = session.stickyNoteToolColor()
      expect(STICKY_NOTE_COLORS).toContain(next)
      place(session, 100 + i * 300)
      expect(session.textEdit?.color).toBe(next)
      session.commitTextEdit('')
      fills.push(board.scene.items[i].fill as string)
    }
    expect(fills.every((fill, i) => i === 0 || fill !== fills[i - 1])).toBe(true)

    // Editing a note offers only real colours, and leaves the random one on.
    place(session, 2000)
    expect(session.styleSettings().settings[0].options).not.toContain(RANDOM_COLOR)
    session.setStyle({ fill: STICKY_NOTE_COLORS[0] })
    session.commitTextEdit('')
    expect(board.scene.items.at(-1)!.fill).toBe(STICKY_NOTE_COLORS[0])
    expect(session.styles.stickyNote.fill).toBe(RANDOM_COLOR)

    session.selection.add(board.scene.items[0].id)
    expect(session.styleSettings().settings[0].options).not.toContain(RANDOM_COLOR)
  })

  it('is added with its text, and undoes as one step', () => {
    const { board, session } = open()
    const before = snapshot(board)
    place(session)
    session.commitTextEdit('Remember this')
    expect(board.scene.items[0]).toMatchObject({ type: 'stickyNote', x: 10, y: 32, w: 180, h: 136, text: 'Remember this', fill: '#f2d675' })
    expectUndoRedo(board, session, before)
  })

  it('stays on the board without any text', () => {
    const { board, session } = open()
    place(session)
    session.commitTextEdit('')
    expect(board.liveCount).toBe(1)
    session.beginTextEdit(board.scene.items[0])
    session.commitTextEdit('  ')
    expect(board.liveCount).toBe(1)
  })

  it('leaves nothing behind when cancelled while new', () => {
    const { board, session } = open()
    place(session)
    session.cancelTextEdit()
    expect(board.liveCount).toBe(0)
    expect(board.canUndo).toBe(false)
  })

  it.each([[0, -1], [0.5, 0], [0.9, 1]])('gets its tilt when placed: a random %s gives %s', (random, tilt) => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(random)
    const { board, session } = open()
    place(session)
    session.commitTextEdit('')
    expect(board.scene.items[0].tilt).toBe(tilt)
    expect(board.scene.items[0].rotation).toBeUndefined()
    spy.mockRestore()
  })

  it('edits on a double-click, keeping its place and tilt', () => {
    const { board, session } = open()
    place(session)
    session.commitTextEdit('one')
    const { id, tilt } = board.scene.items[0]
    session.editTextAt(100, 100)
    expect(session.textEdit?.item?.id).toBe(id)
    expect(session.hidden.has(id)).toBe(true)
    session.commitTextEdit('two')
    expect(board.scene.items[0]).toMatchObject({ id, text: 'two', tilt, x: 10, y: 32 })
    expect(session.hidden.size).toBe(0)
  })

  it('takes its colour from the flyout, while placing and on the selection', () => {
    const { board, session } = open()
    session.setTool('stickyNote')
    expect(session.styleSettings().settings.map((setting) => setting.field)).toEqual(['fill', 'fontSize'])
    session.setStyle({ fill: '#a9dfb6' })
    press(session, [100, 100])
    session.commitTextEdit('')
    const [item] = board.scene.items
    expect(item.fill).toBe('#a9dfb6')

    session.setSelection([item.id])
    session.setStyle({ fill: '#f3b3c6' })
    expect(board.scene.items[0].fill).toBe('#f3b3c6')
  })

  it('takes a new colour while being written on', () => {
    const { board, session } = open()
    place(session)
    session.commitTextEdit('one')
    session.beginTextEdit(board.scene.items[0])
    expect(session.styleSettings().values.fill).toBe('#f2d675')
    session.setStyle({ fill: '#a8cdf5' })
    session.commitTextEdit('one')
    expect(board.scene.items[0].fill).toBe('#a8cdf5')
  })

  it('has handles that resize it freely, and none for rotating', () => {
    const { board, session } = open()
    place(session)
    session.commitTextEdit('')
    session.setSelection([board.scene.items[0].id])
    expect(session.handleTarget()).toMatchObject({ kind: 'box', keepRatio: false, rotatable: false, rotation: 0 })
  })

  it('limits a resize only when it is the only thing selected', () => {
    const { board, session } = open(rect('r'))
    expect(session.resizeLimits(100)).toBeNull()
    session.setSelection(['r'])
    expect(session.resizeLimits(100)).toBeNull()
    place(session)
    session.commitTextEdit('')
    const note = board.scene.items[1]
    session.setSelection([note.id])
    expect(session.resizeLimits(100)).toMatchObject({ minW: 80, sameH: 136 })
    session.setSelection(['r', note.id])
    expect(session.resizeLimits(100)).toBeNull()
  })

  it('keeps its text unstretched in the preview of a resize, with the rest under the matrix', () => {
    const { board, session } = open(rect('r'))
    place(session)
    session.commitTextEdit('Remember this')
    const note = board.scene.items[1]
    session.setSelection(['r', note.id])
    session.beginTransform()
    session.previewTransform({ a: 2, b: 0, c: 0, d: 1, e: 0, f: 0 })

    let scale = 1
    const textScales: number[] = []
    const ctx = new Proxy({
      getTransform: () => 'base',
      setTransform: () => {
        scale = 1
      },
      transform: (a: number) => {
        scale = a
      },
      fillText: () => textScales.push(scale),
    } as Record<string | symbol, unknown>, {
      get: (target, key) => (key in target ? target[key] : vi.fn()),
    })
    session.paintOverlay(new DrawContext(ctx as unknown as CanvasContext, 1))
    expect(textScales).toEqual([1])
  })

  it('takes away the handle for rotating from a group it is in', () => {
    const { board, session } = open(rect('r'))
    session.setSelection(['r'])
    expect(session.handleTarget()).toMatchObject({ rotatable: true })
    place(session)
    session.commitTextEdit('')
    const note = board.scene.items[1]
    session.setSelection(['r', note.id])
    expect(session.handleTarget()).toMatchObject({ rotatable: false })
    session.setSelection(['r'])
    expect(session.handleTarget()).toMatchObject({ rotatable: true })
  })

  it('brings attached arrows along when its text makes it grow', () => {
    const { board, session } = open(rect('r', 400, 0))
    place(session)
    session.commitTextEdit('')
    const note = board.scene.items[1]
    session.setTool('arrow')
    press(session, [note.x + note.w / 2, note.y + note.h], [450, 100])
    const arrow = board.scene.items[2]
    expect(linkOf(arrow, 'start')?.id).toBe(note.id)
    const before = connectorEnds(arrow)

    session.setTool('select')
    session.beginTextEdit(board.get(note.id)!)
    session.commitTextEdit(Array.from({ length: 80 }, () => 'word').join(' '))
    const grown = board.get(note.id)!
    expect(grown.h).toBeGreaterThan(note.h)
    expect(connectorEnds(board.get(arrow.id)!)).not.toEqual(before)
  })
})

describe('snap to grid', () => {
  // A board with snapping on, and the select tool's drag as an Alt-drag when asked.
  function snapping(...items: BoardItem[]) {
    const opened = open(...items)
    opened.board.scene.settings.snapToGrid = true
    return opened
  }
  function drag(session: BoardSession, from: [number, number], to: [number, number], alt = false) {
    session.pointerDown(at(...from))
    session.pointerMove({ ...at(...to), alt })
    session.pointerUp({ ...at(...to), alt })
  }

  it('moves a shape onto the grid nearest where it was dropped, in one undo', () => {
    const { board, session } = snapping(rect('a', 5, 7))
    const before = snapshot(board)
    drag(session, [50, 7], [80, 27])
    expect(board.get('a')).toMatchObject({ x: 24, y: 24 })
    expectUndoRedo(board, session, before)
  })

  it('shows the handles on the grid while dragging', () => {
    const { session } = snapping(rect('a', 5, 7))
    session.pointerDown(at(50, 7))
    session.pointerMove(at(80, 27))
    expect(session.handleTarget()).toMatchObject({ x: 24, y: 24 })
  })

  it('draws a shape with its corners on the grid', () => {
    const { board, session } = snapping()
    session.setTool('rect')
    drag(session, [5, 7], [100, 60])
    expect(board.scene.items[0]).toMatchObject({ x: 0, y: 0, w: 96, h: 72 })
  })

  it('draws a shape at least a cell across, on the side the pointer went', () => {
    const { board, session } = snapping()
    session.setTool('ellipse')
    drag(session, [30, 30], [20, 40])
    expect(board.scene.items[0]).toMatchObject({ x: 0, y: 24, w: 24, h: 24 })
  })

  it('draws a shape freely on a board without snapping, or with Alt held', () => {
    const plain = open()
    plain.session.setTool('rect')
    drag(plain.session, [5, 7], [100, 60])
    expect(plain.board.scene.items[0]).toMatchObject({ x: 5, y: 7, w: 95, h: 53 })

    const held = snapping()
    held.session.setTool('rect')
    drag(held.session, [5, 7], [100, 60], true)
    expect(held.board.scene.items[0]).toMatchObject({ x: 5, y: 7, w: 95, h: 53 })
  })

  it('still makes no shape from a stray click', () => {
    const { board, session } = snapping()
    session.setTool('rect')
    drag(session, [30, 30], [30.5, 30.5])
    expect(board.scene.items).toHaveLength(0)
  })

  it('moves freely on a board without snapping, or with Alt held', () => {
    const plain = open(rect('a', 5, 7))
    drag(plain.session, [50, 7], [80, 27])
    expect(plain.board.get('a')).toMatchObject({ x: 35, y: 27 })

    const held = snapping(rect('a', 5, 7))
    drag(held.session, [50, 7], [80, 27], true)
    expect(held.board.get('a')).toMatchObject({ x: 35, y: 27 })
  })

  it('snaps text, sticky notes and images when moved', () => {
    const note = makeStickyNote('s', '', 105, 105, '#f2d675', 0)
    const image = makeImage('i', 'images/a.png', 5, 7, 50, 50)
    const { session } = snapping(makeText('t', 'Hi', 5, 7, 20, '#fff'), note, image)
    session.setSelection(['t'])
    session.beginSelectionMove()
    expect(session.snappedDrag(30, 20)).toEqual({ dx: 19, dy: 17 })
    session.cancelSelectionMove()

    for (const item of [note, image]) {
      session.setSelection([item.id])
      session.beginSelectionMove()
      const { dx, dy } = session.snappedDrag(0, 0)
      expect((item.x + dx) % 24).toBeCloseTo(0)
      expect((item.y + dy) % 24).toBeCloseTo(0)
      session.cancelSelectionMove()
    }
  })

  it('never snaps pen strokes, and moves them along with what does snap', () => {
    const pen = makePen('p', [3, 3, 40, 40], STYLE)
    const alone = snapping(pen)
    drag(alone.session, [3, 3], [33, 23])
    expect(alone.board.get('p')).toMatchObject({ x: 33, y: 23 })

    const mixed = snapping(rect('a', 5, 7), makePen('p', [300, 300, 340, 340], STYLE))
    mixed.session.setSelection(['a', 'p'])
    drag(mixed.session, [50, 50], [80, 70])
    expect(mixed.board.get('a')).toMatchObject({ x: 24, y: 24 })
    expect(mixed.board.get('p')).toMatchObject({ x: 319, y: 317 })
  })

  it('never snaps an arrow dragged by itself', () => {
    const arrow = makeConnector('l', 'arrow', 5, 5, 105, 5, STYLE)
    const { session } = snapping(arrow)
    session.setSelection(['l'])
    session.beginSelectionMove()
    expect(session.snappedDrag(30, 20)).toEqual({ dx: 30, dy: 20 })
  })

  it('snaps resizing for shapes, sticky notes and images, but not text', () => {
    const { session } = snapping(rect('a'), makeText('t', 'Hi', 200, 0, 20, '#fff'), makeImage('i', 'images/a.png', 0, 200, 50, 50))
    session.setSelection(['a'])
    expect(session.resizeSnapsToGrid()).toBe(true)
    session.setSelection(['i'])
    expect(session.resizeSnapsToGrid()).toBe(true)
    session.setSelection(['t'])
    expect(session.resizeSnapsToGrid()).toBe(false)
    // A resize would scale the text along with the rest.
    session.setSelection(['a', 't'])
    expect(session.resizeSnapsToGrid()).toBe(false)
  })

  it('snaps no resize on a board without snapping', () => {
    const { session } = open(rect('a'))
    session.setSelection(['a'])
    expect(session.resizeSnapsToGrid()).toBe(false)
  })
})
