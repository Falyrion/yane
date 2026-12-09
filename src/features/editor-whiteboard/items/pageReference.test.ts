import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '@/features/editor-whiteboard/model/board'
import { BoardSession } from '@/features/editor-whiteboard/tools/boardSession'
import { collectPageLinks, makePageReference, PAGE_REFERENCE_ICONS, titleLines } from './pageReference'
import { anchorPoint, canResize, canRotate, drawItems, itemOutline } from './registry'
import { makeBoxShape } from './shapes'
import { boardFontFamily, makeText, refreshBoardFont } from './text'
import { DrawContext } from './types'
import type { BoardItem, CanvasContext, DrawResources } from './types'
import type { Scene } from '@/features/editor-whiteboard/model/scene'
import type { PointerInput, SessionHost } from '@/features/editor-whiteboard/tools/boardSession'

const STYLE = { stroke: '#fff', strokeWidth: 2, lineStyle: 'solid' as const }
const reference = () => makePageReference('b', 'page-1', 'note', 200, 100)
const LIVE = { get: (id: string) => (id === 'page-1' ? { title: 'Roadmap', icon: '🗺️' } : null) }
const NO_ICON = { get: () => ({ title: 'Plain' }) }

// What's written, what colours are filled in and what icons are drawn, on a canvas that
// does nothing else.
function draw(item: BoardItem, resources: DrawResources, zoom = 1) {
  const texts: string[] = []
  const fills: string[] = []
  const paths: string[] = []
  const ctx = new Proxy({ globalAlpha: 1, fillStyle: '' } as Record<string, unknown>, {
    get(target, key) {
      if (key === 'fillText') return (text: string) => texts.push(text)
      if (key === 'fill') {
        return (path?: { d: string }) => {
          fills.push(target.fillStyle as string)
          if (path) paths.push(path.d)
        }
      }
      return key in target ? target[key as string] : () => {}
    },
  })
  vi.stubGlobal('Path2D', class {
    d: string
    constructor(d: string) {
      this.d = d
    }
  })
  drawItems(new DrawContext(ctx as unknown as CanvasContext, zoom, resources), [item])
  vi.unstubAllGlobals()
  return { texts, fills, paths }
}

describe('collectPageLinks on a board', () => {
  it('finds the page of every reference, once each', () => {
    const items = [
      makePageReference('a', 'page-1', 'note', 0, 0),
      makePageReference('b', 'page-2', 'whiteboard', 0, 0),
      makePageReference('c', 'page-1', 'note', 0, 0),
    ]
    expect([...collectPageLinks(items)].sort()).toEqual(['page-1', 'page-2'])
  })

  it('only counts references, not shapes or arrows attached to them', () => {
    const arrow = { id: 'c', type: 'connector', start: { id: 'a', anchor: 'left' }, end: { id: 'b', anchor: 'right' } } as unknown as BoardItem
    expect(collectPageLinks([makeBoxShape('r', 'rect', 0, 0, 10, 10, STYLE), arrow]).size).toBe(0)
  })

  it('skips damaged items and references with no page', () => {
    const damaged = [null, 'text', 5, { id: 'x', type: 'pageReference' }] as unknown as BoardItem[]
    expect(collectPageLinks(damaged).size).toBe(0)
  })
})

describe('a page reference', () => {
  it('stores which page it links to, and not what that page is called', () => {
    expect(reference()).toEqual({ id: 'b', type: 'pageReference', x: 68, y: 68, w: 264, h: 64, pageId: 'page-1', pageType: 'note' })
  })

  it('draws the title and icon it finds for its page', () => {
    expect(draw(reference(), { pages: LIVE }).texts).toEqual(['🗺️', 'Roadmap'])
  })

  it('draws what the page is called now, not what it was', () => {
    const renamed = { get: () => ({ title: 'New name' }) }
    expect(draw(reference(), { pages: renamed }).texts).toEqual(['New name'])
  })

  it('shows as deleted when its page is gone', () => {
    const { texts, fills } = draw(makePageReference('b', 'gone', 'note', 0, 0), { pages: LIVE, background: '#123456' })
    expect(texts).toEqual(['Note was deleted'])
    expect(fills[0]).toBe('#123456') // the board's own colour, as a solid surface
  })

  it('says what kind of page was deleted', () => {
    const { texts, paths } = draw(makePageReference('b', 'gone', 'whiteboard', 0, 0), { pages: LIVE })
    expect(texts.join('')).toBe('Whiteboard was deleted') // it takes two lines
    expect(paths).toEqual([PAGE_REFERENCE_ICONS.whiteboard.path])
  })

  it('shows the icon for its kind of page, where the page has none of its own', () => {
    expect(draw(reference(), { pages: NO_ICON }).paths).toEqual([PAGE_REFERENCE_ICONS.note.path])
    expect(draw(makePageReference('b', 'page-1', 'whiteboard', 0, 0), { pages: NO_ICON }).paths).toEqual([PAGE_REFERENCE_ICONS.whiteboard.path])
    expect(draw(makePageReference('b', 'page-1', 'whiteboard', 0, 0), { pages: LIVE }).paths).toEqual([])
  })

  it('counts as a link to a note if its type in the file is unknown', () => {
    const { pageType: _, ...untyped } = reference()
    expect(draw(untyped as BoardItem, { pages: NO_ICON }).paths).toEqual([PAGE_REFERENCE_ICONS.note.path])
  })

  it('is left without text when zoomed far out', () => {
    expect(draw(reference(), { pages: LIVE }, 0.2).texts).toEqual([])
  })

  it('takes arrows at the middle of its sides, on its box and not its shadow', () => {
    expect(anchorPoint(reference(), 'top')).toEqual({ x: 200, y: 68 })
    expect(anchorPoint(reference(), 'right')).toEqual({ x: 332, y: 100 })
    expect(itemOutline(reference())).toEqual({ x0: 68, y0: 68, x1: 332, y1: 132 })
  })

  it('can be neither turned nor resized', () => {
    expect(canRotate(reference())).toBe(false)
    expect(canResize(reference())).toBe(false)
  })
})

describe('the font on a board', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    refreshBoardFont()
  })

  // A page whose theme has this font, and a canvas that records the fonts it's given.
  function theme(family: string) {
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => family }))
    refreshBoardFont()
  }

  function fontsDrawnWith(item: BoardItem) {
    const fonts: string[] = []
    const ctx = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
      get(target, key) {
        return key in target ? target[key as string] : () => {}
      },
      set(target, key, value) {
        if (key === 'font') fonts.push(value)
        target[key as string] = value
        return true
      },
    })
    drawItems(new DrawContext(ctx as unknown as CanvasContext, 1, { pages: LIVE }), [item])
    return fonts
  }

  it('is the one the theme has, and follows it', () => {
    theme('"Theme One", sans-serif')
    expect(fontsDrawnWith(makeText('t', 'hi', 0, 0, 20, '#fff'))).toEqual(['20px "Theme One", sans-serif'])
    expect(fontsDrawnWith(reference())).toContain('600 15px "Theme One", sans-serif')

    theme('"Theme Two", sans-serif')
    expect(fontsDrawnWith(makeText('t', 'hi', 0, 0, 20, '#fff'))).toEqual(['20px "Theme Two", sans-serif'])
    expect(fontsDrawnWith(reference())).toContain('600 15px "Theme Two", sans-serif')
  })

  it('is a plain sans-serif where the theme has none', () => {
    theme('')
    expect(boardFontFamily()).toBe('sans-serif')
  })

  it('makes a sticky note break its lines again', async () => {
    // Every font but the wide one fits this on one line.
    const measured = { font: '', measureText: (line: string) => ({ width: line.length * (measured.font.includes('Wide') ? 20 : 1) }) }
    vi.stubGlobal('OffscreenCanvas', class { getContext = () => measured })

    // Fresh copies, as the canvas to measure with is only looked for once.
    vi.resetModules()
    const { refreshBoardFont: refresh } = await import('./text')
    const { makeStickyNote: makeNote } = await import('./stickyNote')
    const { drawItems: drawAll } = await import('./registry')
    const useFont = (family: string) => {
      vi.stubGlobal('document', { documentElement: {} })
      vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => family }))
      refresh()
    }

    useFont('Narrow')
    const fillTexts: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key) => (key === 'fillText' ? (text: string) => fillTexts.push(text) : key in target ? target[key as string] : () => {}),
      set: (target, key, value) => {
        target[key as string] = value
        return true
      },
    })
    const note = makeNote('n', 'two words', 0, 0, '#fff', 0)
    const linesDrawn = () => {
      fillTexts.length = 0
      drawAll(new DrawContext(ctx as unknown as CanvasContext, 1), [note])
      return fillTexts.length
    }
    expect(linesDrawn()).toBe(1)
    useFont('Wide')
    expect(linesDrawn()).toBe(2)
  })
})

describe('titleLines', () => {
  const measure = (line: string) => line.length

  it('leaves a title that fits as it is', () => {
    expect(titleLines('short', 10, measure)).toEqual(['short'])
    expect(titleLines('two whole lines', 10, measure)).toEqual(['two whole ', 'lines'])
  })

  it('cuts off what takes more than two lines, with an ellipsis that fits', () => {
    const lines = titleLines('one two three four five six seven', 10, measure)
    expect(lines).toHaveLength(2)
    expect(lines[1].endsWith('…')).toBe(true)
    expect(lines[1].length).toBeLessThanOrEqual(10)
  })
})

describe('a page reference on a board', () => {
  let host: SessionHost

  beforeEach(() => {
    host = {
      zoom: () => 1,
      invalidate: vi.fn(),
      requestOverlay: vi.fn(),
      drawOverlayNow: vi.fn(),
      whenDrawn: () => Promise.resolve(),
      uiChanged: vi.fn(),
      handlesChanged: vi.fn(),
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function open(...items: BoardItem[]) {
    const board = new Board({ version: 1, settings: {}, items } as Scene)
    return { board, session: new BoardSession(board, host) }
  }

  const at = (x: number, y: number): PointerInput => ({ x, y, screenX: x, screenY: y, shift: false })

  it('is added selected, with the Select tool, as one undo', () => {
    const { board, session } = open()
    session.setTool('pen')
    session.addPageReference('page-1', 'note', 200, 100)

    const [item] = board.scene.items as BoardItem[]
    expect(item).toMatchObject({ pageId: 'page-1', pageType: 'note', x: 68, y: 68 })
    expect(session.toolName).toBe('select')
    expect([...session.selection]).toEqual([item.id])
    session.undo()
    expect(board.scene.items).toEqual([])
  })

  it('has no handles to resize or turn it with, but can be moved', () => {
    const { board, session } = open(reference())
    session.setSelection(['b'])
    expect(session.handleTarget()).toMatchObject({ kind: 'box', resizable: false, rotatable: false })

    session.pointerDown(at(200, 100))
    session.pointerMove(at(220, 130))
    session.pointerUp(at(220, 130))
    expect(board.get('b')).toMatchObject({ x: 88, y: 98, w: 264, h: 64 })
  })

  it('keeps a group it is part of from being resized, until it leaves', () => {
    const { session } = open(reference(), makeBoxShape('r', 'rect', 0, 300, 50, 350, STYLE))
    session.setSelection(['b', 'r'])
    expect(session.handleTarget()).toMatchObject({ resizable: false, rotatable: false })
    session.setSelection(['r'])
    expect(session.handleTarget()).toMatchObject({ resizable: true, rotatable: true })
  })

  it('follows the pointer as what is hovered, and only with the Select tool', () => {
    const { session } = open(reference())
    session.pointerMove(at(200, 100))
    expect(session.hoveredPageReference?.id).toBe('b')
    session.pointerMove(at(600, 600))
    expect(session.hoveredPageReference).toBeNull()

    session.pointerMove(at(200, 100))
    session.pointerLeft()
    expect(session.hoveredPageReference).toBeNull()

    session.setTool('pen')
    session.pointerMove(at(200, 100))
    expect(session.hoveredPageReference).toBeNull()
  })

  it('is found by a click, and what is on top of it wins', () => {
    const { session } = open(reference(), makeBoxShape('r', 'rect', 150, 80, 180, 120, { ...STYLE, fill: '#000' }))
    expect(session.pageReferenceAt(250, 100)?.id).toBe('b')
    expect(session.pageReferenceAt(165, 100)).toBeNull()
  })
})
