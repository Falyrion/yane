import { describe, expect, it } from 'vitest'

import { widthsAfterResize } from './ColumnView'

describe('widthsAfterResize', () => {
  it('moves width from one column to the other', () => {
    expect(widthsAfterResize([300, 300], 1, 60, 50)).toEqual([1.2, 0.8])
    expect(widthsAfterResize([300, 300], 1, -60, 50)).toEqual([0.8, 1.2])
  })

  it('leaves the other columns alone', () => {
    expect(widthsAfterResize([200, 200, 200], 1, 100, 50)).toEqual([1.5, 0.5, 1])
    expect(widthsAfterResize([200, 200, 200], 2, -100, 50)).toEqual([1, 0.5, 1.5])
  })

  it('stops where a column would get too narrow', () => {
    expect(widthsAfterResize([300, 300], 1, 1000, 60)).toEqual([1.8, 0.2])
    expect(widthsAfterResize([300, 300], 1, -1000, 60)).toEqual([0.2, 1.8])
  })

  it('goes by the size on screen, whatever the widths were before', () => {
    const widths = widthsAfterResize([211, 100, 389], 2, 0, 50)
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(3, 2)
    expect(widthsAfterResize([200, 200, 200], 1, 0, 50)).toEqual([1, 1, 1])
  })
})
