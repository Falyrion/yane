import { describe, expect, it, vi } from 'vitest'
import { PinchGesture } from './pinchGesture'

const pointer = (pointerId: number, clientX: number, clientY: number, pointerType = 'touch') =>
  ({ pointerId, clientX, clientY, pointerType, isPrimary: pointerId === 1 }) as PointerEvent

function setup() {
  const handlers = { start: vi.fn(), move: vi.fn(), end: vi.fn() }
  return { pinch: new PinchGesture(handlers), handlers }
}

describe('PinchGesture', () => {
  it('leaves one finger and the mouse alone', () => {
    const { pinch, handlers } = setup()
    expect(pinch.down(pointer(1, 0, 0))).toBe(false)
    expect(pinch.move(pointer(1, 50, 0))).toBe(false)
    expect(pinch.up(pointer(1, 50, 0))).toBe(false)
    expect(pinch.down(pointer(7, 0, 0, 'mouse'))).toBe(false)
    expect(pinch.move(pointer(7, 50, 0, 'mouse'))).toBe(false)
    expect(pinch.up(pointer(7, 50, 0, 'mouse'))).toBe(false)
    expect(handlers.start).not.toHaveBeenCalled()
  })

  it('reports the change since the second finger came down', () => {
    const { pinch, handlers } = setup()
    pinch.down(pointer(1, 100, 100))
    expect(pinch.down(pointer(2, 200, 100))).toBe(true)
    expect(handlers.start).toHaveBeenCalledTimes(1)

    pinch.move(pointer(1, 50, 120))
    expect(pinch.move(pointer(2, 250, 120))).toBe(true)
    expect(handlers.move).toHaveBeenLastCalledWith({ clientX: 150, clientY: 120, dx: 0, dy: 20, scale: 2 })
  })

  it('keeps the last finger from acting by itself until it is up', () => {
    const { pinch, handlers } = setup()
    pinch.down(pointer(1, 0, 0))
    pinch.down(pointer(2, 100, 0))
    expect(pinch.up(pointer(1, 0, 0))).toBe(true)
    expect(pinch.move(pointer(2, 300, 0))).toBe(true)
    expect(handlers.move).not.toHaveBeenCalled()
    expect(handlers.end).not.toHaveBeenCalled()

    expect(pinch.up(pointer(2, 300, 0))).toBe(true)
    expect(handlers.end).toHaveBeenCalledTimes(1)
    expect(pinch.down(pointer(1, 0, 0))).toBe(false)
  })

  it('measures afresh when a finger is put back down or swapped for a third', () => {
    const { pinch, handlers } = setup()
    pinch.down(pointer(1, 0, 0))
    pinch.down(pointer(2, 100, 0))
    pinch.up(pointer(2, 100, 0))
    pinch.down(pointer(3, 50, 0))
    pinch.move(pointer(3, 100, 0))
    expect(handlers.move).toHaveBeenLastCalledWith(expect.objectContaining({ scale: 2 }))

    pinch.down(pointer(4, 300, 0))
    pinch.up(pointer(1, 0, 0))
    pinch.move(pointer(4, 500, 0))
    expect(handlers.move).toHaveBeenLastCalledWith(expect.objectContaining({ clientX: 300, scale: 2 }))
    expect(handlers.start).toHaveBeenCalledTimes(3)
  })

  it('forgets fingers that went up unseen once a first finger comes down', () => {
    const { pinch, handlers } = setup()
    pinch.down(pointer(1, 0, 0))
    pinch.down(pointer(2, 100, 0))
    expect(pinch.down(pointer(1, 0, 0))).toBe(false)
    expect(handlers.end).toHaveBeenCalledTimes(1)
  })
})
