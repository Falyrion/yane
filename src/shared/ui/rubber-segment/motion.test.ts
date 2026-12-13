import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { easeOut, MovingValue, spring, type Path } from './motion'

// The velocity a path reports has to be the slope of its values.
function expectVelocityToMatch(path: Path) {
  const h = 1e-6
  for (const time of [0.01, 0.05, 0.1, 0.2]) {
    const slope = (path.at(time + h).value - path.at(time - h).value) / (2 * h)
    expect(path.at(time).velocity).toBeCloseTo(slope, 2)
  }
}

function highest(path: Path): number {
  let max = -Infinity
  for (let time = 0; time <= path.duration; time += 0.001) max = Math.max(max, path.at(time).value)
  return max
}

describe('easeOut', () => {
  it('goes from start to end', () => {
    const path = easeOut(10, 90, 0.25)
    expect(path.at(0).value).toBe(10)
    expect(path.at(0.25).value).toBe(90)
    expectVelocityToMatch(path)
  })
})

describe('spring', () => {
  it.each([0, 0.2])('starts at its value and velocity and settles in time (bounce %s)', (bounce) => {
    const path = spring(0, 100, 400, 0.3, bounce)
    expect(path.at(0).value).toBeCloseTo(0)
    expect(path.at(0).velocity).toBeCloseTo(400)
    expect(Math.abs(path.at(0.3).value - 100)).toBeLessThan(0.5)
    expectVelocityToMatch(path)
  })

  it('has 0.1% of the way left at its duration without bounce, as in Motion', () => {
    expect(spring(0, 1, 0, 0.3).at(0.3).value).toBeCloseTo(0.999, 5)
  })

  it('only overshoots with bounce', () => {
    expect(highest(spring(0, 100, 0, 0.3))).toBeLessThanOrEqual(100)
    expect(highest(spring(0, 100, 0, 0.4, 0.2))).toBeGreaterThan(101)
  })
})

describe('MovingValue', () => {
  let now = 0
  let frames = new Map<number, FrameRequestCallback>()
  let id = 0

  // Run the waiting frame callbacks `ms` later.
  function advance(ms: number) {
    now += ms
    const due = [...frames.values()]
    frames.clear()
    for (const callback of due) callback(now)
  }

  beforeEach(() => {
    now = 0
    frames = new Map()
    vi.stubGlobal('performance', { now: () => now })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (frame: number) => frames.delete(frame))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('follows a path to its exact end', () => {
    const onChange = vi.fn()
    const onArrive = vi.fn()
    const moving = new MovingValue(onChange)
    moving.follow(spring(0, 50, 0, 0.3), onArrive)
    advance(100)
    expect(moving.value).toBeGreaterThan(0)
    expect(moving.value).toBeLessThan(50)
    expect(moving.velocity).toBeGreaterThan(0)
    expect(onArrive).not.toHaveBeenCalled()
    advance(200)
    expect(moving.value).toBe(50)
    expect(moving.velocity).toBe(0)
    expect(onArrive).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(frames.size).toBe(0)
  })

  it('drops the old movement when set or sent elsewhere', () => {
    const onArrive = vi.fn()
    const moving = new MovingValue(() => {})
    moving.follow(easeOut(0, 50, 0.2), onArrive)
    advance(100)
    moving.follow(easeOut(moving.value, 10, 0.2))
    expect(frames.size).toBe(1)
    moving.set(5)
    advance(500)
    expect(moving.value).toBe(5)
    expect(onArrive).not.toHaveBeenCalled()
  })
})
