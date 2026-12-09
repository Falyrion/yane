import { describe, expect, it } from 'vitest'
import { decodePoints, encodePoints } from './points'

describe('encodePoints', () => {
  it('round-trips to within the rounding of a tenth', () => {
    const points = [10.04, -20.26, 13.5, -18.11, 9.99, 400.71, -1250.3, 77]
    const decoded = decodePoints(encodePoints(points))
    expect(decoded.length).toBe(points.length)
    points.forEach((value, i) => expect(Math.abs(decoded[i] - value)).toBeLessThanOrEqual(0.0501))
  })

  it('keeps a single point', () => {
    const decoded = decodePoints(encodePoints([5, 6]))
    expect(Array.from(decoded)).toEqual([5, 6])
  })

  it('survives every base64 padding length', () => {
    for (const count of [2, 3, 4, 5, 6]) {
      const points = Array.from({ length: count * 2 }, (_, i) => i * 1.5)
      const decoded = decodePoints(encodePoints(points))
      expect(decoded.length).toBe(points.length)
      expect(decoded[decoded.length - 1]).toBeCloseTo(points[points.length - 1], 1)
    }
  })

  it('splits a jump too long for one step, keeping the ends and the line', () => {
    const decoded = decodePoints(encodePoints([0, 0, 10000, 5000]))
    expect(decoded.length).toBeGreaterThan(4)
    expect(decoded[decoded.length - 2]).toBeCloseTo(10000, 1)
    expect(decoded[decoded.length - 1]).toBeCloseTo(5000, 1)
    for (let i = 0; i < decoded.length; i += 2) {
      expect(Math.abs(decoded[i + 1] - decoded[i] / 2)).toBeLessThanOrEqual(0.1)
    }
  })

  it('moves a stroke by changing only its first point', () => {
    const encoded = encodePoints([100, 100, 103, 98, 107, 101])
    const moved = decodePoints({ o: [encoded.o[0] + 50, encoded.o[1] - 20], d: encoded.d })
    expect(Array.from(moved)).toEqual([150, 80, 153, 78, 157, 81])
  })

  it('stays JSON', () => {
    const encoded = encodePoints([1.5, 2.5, 3.5, 4.5])
    expect(JSON.parse(JSON.stringify(encoded))).toEqual(encoded)
  })
})
