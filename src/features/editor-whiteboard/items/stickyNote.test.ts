import { describe, expect, it, vi } from 'vitest'
import { anchorPoint, canRotate, drawItems, hitTestItem, isLinkable, itemBounds, itemOutline, moveItem, reflowsOnResize, resizeLimitsOf, styleGroupOf, transformItem } from './registry'
import { makeStickyNote, STICKY_NOTE_COLORS, STICKY_NOTE_SHADOW_BLUR, STICKY_NOTE_SHADOW_OFFSET, stickyNoteColorFor, tiltFor, withStickyNoteText, wrapText } from './stickyNote'
import { DrawContext } from './types'
import type { BoardItem, CanvasContext } from './types'

// Every character is 10 wide.
const measure = (line: string) => line.length * 10

describe('wrapText', () => {
  it('leaves what fits on one line', () => {
    expect(wrapText('one two', 70, measure)).toEqual(['one two'])
  })

  it('breaks between words', () => {
    expect(wrapText('one two three', 70, measure)).toEqual(['one two ', 'three'])
  })

  it('does not count spaces at the end of a line', () => {
    expect(wrapText('one two   three', 70, measure)).toEqual(['one two   ', 'three'])
  })

  it('keeps the line breaks that were typed, blank lines included', () => {
    expect(wrapText('one\n\ntwo\n', 70, measure)).toEqual(['one', '', 'two', ''])
  })

  it('breaks after a hyphen', () => {
    expect(wrapText('well-known', 50, measure)).toEqual(['well-', 'known'])
  })

  it('moves a word that is too long to its own line, and only then breaks it', () => {
    expect(wrapText('ab cdefghijkl', 50, measure)).toEqual(['ab ', 'cdefg', 'hijkl'])
  })

  it('always puts at least one character on a line', () => {
    expect(wrapText('abc', 1, measure)).toEqual(['a', 'b', 'c'])
  })

  it('has one empty line for no text', () => {
    expect(wrapText('', 70, measure)).toEqual([''])
  })
})

describe('sticky note', () => {
  const note = (text = '', tilt = 0) => makeStickyNote('a', text, 100, 100, '#f2d675', tilt)
  const LONG = Array.from({ length: 60 }, () => 'word').join(' ')

  it('is centred on where it was placed, at the size in the design', () => {
    expect(note()).toMatchObject({ type: 'stickyNote', x: 10, y: 32, w: 180, h: 136, minH: 136, fill: '#f2d675', text: '' })
  })

  it('grows when its text needs the room, and goes back when it no longer does', () => {
    const grown = withStickyNoteText(note(), LONG)
    expect(grown.h).toBeGreaterThan(136)
    expect(withStickyNoteText(grown, 'short').h).toBe(136)
  })

  it('keeps the same top and width as it grows', () => {
    const grown = withStickyNoteText(note(), LONG)
    expect(grown).toMatchObject({ x: 10, y: 32, w: 180 })
  })

  it('has a tilt of -1, 0 or 1 degrees, each as likely', () => {
    expect([0, 0.33, 0.34, 0.66, 0.67, 0.999].map(tiltFor)).toEqual([-1, -1, 0, 0, 1, 1])
  })

  it('picks a random colour from its own, never the one before', () => {
    expect([0, 0.999].map((r) => stickyNoteColorFor(r))).toEqual([STICKY_NOTE_COLORS[0], STICKY_NOTE_COLORS.at(-1)])
    expect(stickyNoteColorFor(0, STICKY_NOTE_COLORS[0])).toBe(STICKY_NOTE_COLORS[1])
    for (let r = 0; r < 1; r += 0.05) expect(stickyNoteColorFor(r, STICKY_NOTE_COLORS[2])).not.toBe(STICKY_NOTE_COLORS[2])
  })

  it('takes arrows at the sides of its box, whatever its tilt', () => {
    const tilted = note('', 1)
    expect(isLinkable(tilted)).toBe(true)
    expect(anchorPoint(tilted, 'right')).toEqual({ x: 190, y: 100 })
  })

  it('counts a press on its box', () => {
    expect(hitTestItem(note(), 11, 33, 0)).toBe(true)
    expect(hitTestItem(note(), 9, 33, 0)).toBe(false)
  })

  it('cannot be rotated', () => {
    expect(canRotate(note())).toBe(false)
  })

  it('has its own style group', () => {
    expect(styleGroupOf('stickyNote')).toBe('stickyNote')
  })

  it('paints past its box, with an outline that stays on it', () => {
    const item = note('', 1)
    const bounds = itemBounds(item)!
    expect(bounds.y1).toBeGreaterThanOrEqual(item.y + item.h + STICKY_NOTE_SHADOW_BLUR + STICKY_NOTE_SHADOW_OFFSET)
    expect(itemOutline(item)).toEqual({ x0: 10, y0: 32, x1: 190, y1: 168 })
  })

  it('moves as a box', () => {
    expect(moveItem(note(), 5, 7)).toMatchObject({ x: 15, y: 39, w: 180, h: 136 })
  })

  describe('resized', () => {
    const SENTENCE = 'one two three four five six seven eight'

    // Stretches about its top left, as dragging its right or bottom side does.
    const resized = (item: BoardItem, w: number, h = item.h) =>
      transformItem(item, {
        a: w / item.w,
        b: 0,
        c: 0,
        d: h / item.h,
        e: item.x - (item.x * w) / item.w,
        f: item.y - (item.y * h) / item.h,
      })

    it('takes the new box', () => {
      expect(resized(note('short'), 300, 200)).toMatchObject({ x: 10, y: 32, w: 300, h: 200, minH: 200 })
    })

    it('follows a handle on its left or top', () => {
      // Stretches about its bottom right.
      const item = note()
      const right = item.x + item.w
      const bottom = item.y + item.h
      const out = transformItem(item, { a: 0.5, b: 0, c: 0, d: 2, e: right * 0.5, f: bottom * -1 })
      expect(out).toMatchObject({ w: 90, h: 272 })
      expect(out.x + out.w).toBeCloseTo(right)
      expect(out.y + out.h).toBeCloseTo(bottom)
    })

    it('wraps its text and grows when made narrower than the text, keeping its top', () => {
      const item = withStickyNoteText(note(), SENTENCE)
      const narrow = resized(item, 80)
      expect(narrow.w).toBe(80)
      expect(narrow.h).toBeGreaterThan(item.h)
      expect(narrow).toMatchObject({ x: 10, y: 32 })
    })

    it('draws its text at the same size, whatever size it is', () => {
      const fonts: string[] = []
      const ctx = {
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        arcTo: vi.fn(),
        closePath: vi.fn(),
        fill: vi.fn(),
        fillText: vi.fn(),
        set font(value: string) {
          fonts.push(value)
        },
      }
      const item = withStickyNoteText(note(), 'hello')
      drawItems(new DrawContext(ctx as unknown as CanvasContext, 1), [item, resized(item, 400, 400)])
      expect(fonts).toHaveLength(1) // and so it's only set once
      expect(fonts[0]).toContain('15px')
    })

    it('cannot be made shorter than its text', () => {
      const item = withStickyNoteText(note(), LONG)
      const out = resized(item, item.w, 20)
      expect(out.h).toBe(item.h)
      expect(out.minH).toBe(20)
    })

    it('goes back to its height when a side is dragged in and out again', () => {
      const item = withStickyNoteText(note(), SENTENCE)
      const narrow = resized(item, 80)
      expect(narrow.minH).toBe(136)
      const wide = resized(narrow, 180, resizeLimitsOf(narrow, 180)!.sameH)
      expect(wide).toMatchObject({ h: 136, minH: 136 })
    })

    it('keeps the height it was given when its text changes', () => {
      const tall = resized(note(), 180, 300)
      expect(withStickyNoteText(tall, 'short').h).toBe(300)
      const short = resized(note(), 180, 60)
      const grown = withStickyNoteText(short, LONG)
      expect(grown.h).toBeGreaterThan(60)
      expect(withStickyNoteText(grown, '').h).toBe(60)
    })

    it('has a least width', () => {
      expect(resized(note(), 10).w).toBe(80)
    })

    it('wraps the same way as when written on at that width', () => {
      const out = resized(withStickyNoteText(note(), LONG), 100)
      expect(out.h).toBe(withStickyNoteText({ ...note(), w: 100 }, LONG).h)
    })

    it('has no rotation after a transform that turns it', () => {
      const out = transformItem(note(), { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 })
      expect(out.rotation).toBeUndefined()
    })

    it('lays itself out again rather than being stretched', () => {
      expect(reflowsOnResize(note())).toBe(true)
    })

    it('gives the limits of a resize at a width', () => {
      const item = withStickyNoteText(note(), SENTENCE)
      const same = resizeLimitsOf(item, 180)!
      expect(same.minW).toBe(80)
      expect(same.minH).toBeLessThan(136)
      expect(same.sameH).toBe(136)
      const narrow = resizeLimitsOf(item, 80)!
      expect(narrow.minH).toBeGreaterThan(136)
      expect(narrow.sameH).toBe(narrow.minH)
    })
  })

  describe('drawn', () => {
    function draw(tilt: number, zoom = 1, text = 'hello') {
      const calls: string[] = []
      const fillText = vi.fn()
      const fillRect = vi.fn()
      const ctx = {
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        arcTo: vi.fn(),
        closePath: vi.fn(),
        translate: vi.fn(),
        rotate: (angle: number) => calls.push(`rotate ${angle.toFixed(4)}`),
        fill: () => calls.push('fill'),
        fillText: () => {
          calls.push('text')
          fillText()
        },
        fillRect,
        shadowBlur: 0,
      }
      drawItems(new DrawContext(ctx as unknown as CanvasContext, zoom), [note(text, tilt)])
      return { calls, ctx, fillText, fillRect }
    }

    // The paper is filled once under each of its two shadows.
    it('tilts the paper and turns back before the text', () => {
      const angle = (Math.PI / 180).toFixed(4)
      expect(draw(1).calls).toEqual([`rotate ${angle}`, `rotate -${angle}`, 'fill', 'fill', 'text'])
    })

    it('does not turn anything without a tilt', () => {
      expect(draw(0).calls).toEqual(['fill', 'fill', 'text'])
    })

    it('fills the paper once when too small on screen for a shadow', () => {
      expect(draw(0, 0.1, '').calls).toEqual(['fill'])
    })

    it('has a soft shadow up close, and leaves none switched on', () => {
      const { ctx } = draw(0)
      expect(ctx.shadowBlur).toBe(0)
    })

    it('draws lines as bars when too small to read', () => {
      const { fillText, fillRect } = draw(0, 0.2)
      expect(fillText).not.toHaveBeenCalled()
      expect(fillRect).toHaveBeenCalledTimes(1)
    })

    it('is only paper when further out still', () => {
      const { fillText, fillRect, calls } = draw(0, 0.12)
      expect(fillText).not.toHaveBeenCalled()
      expect(fillRect).not.toHaveBeenCalled()
      expect(calls).toEqual(['fill'])
    })
  })
})
