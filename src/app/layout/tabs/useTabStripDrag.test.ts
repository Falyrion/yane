import { describe, expect, it } from 'vitest'
import { clampOffset, dropIndex, type Slot } from './useTabStripDrag'

// Four tabs of 100px, 4px apart.
const slots: Slot[] = [0, 104, 208, 312].map((left) => ({ left, width: 100 }))

describe('clampOffset', () => {
  it('keeps the tab between the first and the last slot', () => {
    expect(clampOffset(slots, 1, 50, 0)).toBe(50)
    expect(clampOffset(slots, 1, -500, 0)).toBe(-104)
    expect(clampOffset(slots, 1, 500, 0)).toBe(208)
  })

  it('lets the tab go on to the end of the room behind the last slot', () => {
    expect(clampOffset(slots, 1, 500, 612)).toBe(408)
  })
})

describe('dropIndex', () => {
  it('stays until the leading edge passes the middle of the next tab', () => {
    expect(dropIndex(slots, 1, 0)).toBe(1)
    expect(dropIndex(slots, 1, 53)).toBe(1)
    expect(dropIndex(slots, 1, 55)).toBe(2)
    expect(dropIndex(slots, 1, -53)).toBe(1)
    expect(dropIndex(slots, 1, -55)).toBe(0)
  })

  it('reaches both ends', () => {
    expect(dropIndex(slots, 0, clampOffset(slots, 0, 999, 0))).toBe(3)
    expect(dropIndex(slots, 0, clampOffset(slots, 0, 999, 900))).toBe(3)
    expect(dropIndex(slots, 3, clampOffset(slots, 3, -999, 0))).toBe(0)
  })
})
