import { describe, expect, it } from 'vitest'
import { placeAt } from './useTabListDrag'

describe('placeAt', () => {
  it('takes the next place once the tab is more than halfway there', () => {
    expect(placeAt(1, 23, 4, 48)).toEqual({ offset: 23, to: 1 })
    expect(placeAt(1, 25, 4, 48)).toEqual({ offset: 25, to: 2 })
    expect(placeAt(1, -25, 4, 48)).toEqual({ offset: -25, to: 0 })
  })

  it('keeps the tab in the list', () => {
    expect(placeAt(1, 1000, 4, 48)).toEqual({ offset: 96, to: 3 })
    expect(placeAt(2, -1000, 4, 48)).toEqual({ offset: -96, to: 0 })
  })

  it('leaves an only tab where it is', () => {
    expect(placeAt(0, 50, 1, 48).to).toBe(0)
  })
})
