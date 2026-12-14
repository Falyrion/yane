import { describe, expect, it } from 'vitest'
import { placeAtCaret } from './useCaretPopover'

const picker = { width: 359, height: 400 }
const caretAt = (top: number, left = 20) => ({ left, right: left, top, bottom: top + 20 })
const desktop = { left: 0, top: 0, right: 1280, bottom: 800 }
const phone = { left: 0, top: 0, right: 375, bottom: 440 } // above the keyboard

describe('placeAtCaret', () => {
  it('opens below the caret when there is room', () => {
    expect(placeAtCaret(caretAt(200), picker, desktop)).toMatchObject({ top: 226, left: 20 })
  })

  it('opens above the caret near the bottom', () => {
    expect(placeAtCaret(caretAt(700), picker, desktop)).toMatchObject({ top: 294 })
  })

  it('takes the larger side and fits it when neither has enough room', () => {
    expect(placeAtCaret(caretAt(250), picker, phone)).toMatchObject({ top: 8, room: 236 })
    expect(placeAtCaret(caretAt(100), picker, phone)).toMatchObject({ top: 126, room: 306 })
  })

  it('stays inside the visible part when the keyboard moved the page', () => {
    const screen = { left: 0, top: 120, right: 375, bottom: 560 }
    const { top, room } = placeAtCaret(caretAt(400), picker, screen)
    expect(top).toBe(128)
    expect(top + room).toBeLessThanOrEqual(394)
  })

  it('stays inside sideways', () => {
    expect(placeAtCaret(caretAt(100, 300), picker, phone).left).toBe(8)
    expect(placeAtCaret(caretAt(100, 1200), picker, desktop).left).toBe(913)
  })
})
