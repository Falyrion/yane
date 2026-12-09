import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BoardImages } from './boardImages'
import type { ImageLoader, LoadedImage } from './boardImages'

const NATURAL_WIDTH = 2048

// A loader whose files finish loading only when a test says so.
function setup(naturalWidth = NATURAL_WIDTH) {
  const pending: { src: string, width: number | null, finish(ok?: boolean): void }[] = []
  const closed: unknown[] = []
  const load = vi.fn<ImageLoader>((src, width) => new Promise((resolve, reject) => {
    pending.push({
      src,
      width,
      finish(ok = true) {
        if (!ok) {
          reject(new Error('missing'))
          return
        }
        const actual = width === null ? naturalWidth : Math.min(width, naturalWidth)
        const source = { close: () => closed.push(source), src, width: actual } as unknown as ImageBitmap
        resolve({ source, width: actual, height: actual, naturalWidth } satisfies LoadedImage)
      },
    })
  }))
  const onLoaded = vi.fn()
  let time = 0
  const images = new BoardImages(load, onLoaded, () => time)
  return { images, load, pending, onLoaded, closed, tick: (ms: number) => { time += ms } }
}

const settle = () => vi.advanceTimersByTimeAsync(50)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('BoardImages', () => {
  it('has nothing at first, then the image once it loads', async () => {
    const { images, pending, onLoaded } = setup()
    expect(images.get('a', 100)).toBeNull()
    pending[0].finish()
    await settle()
    expect(images.get('a', 100)).toMatchObject({ src: 'a' })
    expect(onLoaded).toHaveBeenCalledWith(new Set(['a']))
  })

  it('does not load what is too small on screen to see', () => {
    const { images, load } = setup()
    expect(images.get('a', 8)).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('decodes close to the size shown', () => {
    const { images, pending } = setup()
    images.get('small', 100)
    images.get('medium', 300)
    images.get('big', 1000)
    images.get('huge', 1500)
    expect(pending.map(({ width }) => width)).toEqual([256, 512, 1024, null])
  })

  it('asks once, however often it is drawn while loading', () => {
    const { images, load } = setup()
    images.get('a', 100)
    images.get('a', 100)
    images.get('a', 200)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('decodes bigger when zoomed in, showing the small one meanwhile', async () => {
    const { images, pending, closed } = setup()
    images.get('a', 100)
    pending[0].finish()
    await settle()
    const small = images.get('a', 100)

    expect(images.get('a', 800)).toBe(small)
    expect(pending[1].width).toBe(1024)
    pending[1].finish()
    await settle()

    expect(images.get('a', 800)).toMatchObject({ width: 1024 })
    expect(closed).toEqual([small])
  })

  it('stays with what it has when zoomed out', async () => {
    const { images, pending, load } = setup()
    images.get('a', 800)
    pending[0].finish()
    await settle()
    images.get('a', 100)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('never asks for more than the file holds', async () => {
    const { images, pending, load } = setup(400)
    images.get('a', 300)
    pending[0].finish()
    await settle()
    images.get('a', 3000)
    images.get('a', 3000)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('reports a file that cannot be loaded, and does not try again', async () => {
    const { images, pending, load, onLoaded } = setup()
    images.get('gone', 100)
    pending[0].finish(false)
    await settle()
    expect(images.get('gone', 100)).toBe('missing')
    expect(images.get('gone', 1000)).toBe('missing')
    expect(load).toHaveBeenCalledTimes(1)
    expect(onLoaded).toHaveBeenCalledWith(new Set(['gone']))
  })

  it('keeps the small one if a bigger decode fails', async () => {
    const { images, pending } = setup()
    images.get('a', 100)
    pending[0].finish()
    await settle()
    const small = images.get('a', 100)
    images.get('a', 800)
    pending[1].finish(false)
    await settle()
    expect(images.get('a', 100)).toBe(small)
  })

  it('loads a few at a time, newest first', async () => {
    const { images, pending, load } = setup()
    for (const src of ['a', 'b', 'c', 'd', 'e', 'f']) images.get(src, 100)
    expect(load).toHaveBeenCalledTimes(4)
    pending[0].finish()
    await settle()
    expect(pending[4].src).toBe('f')
  })

  it('reports a burst of loads together', async () => {
    const { images, pending, onLoaded } = setup()
    images.get('a', 100)
    images.get('b', 100)
    pending[0].finish()
    pending[1].finish()
    await settle()
    expect(onLoaded).toHaveBeenCalledTimes(1)
    expect(onLoaded).toHaveBeenCalledWith(new Set(['a', 'b']))
  })

  it('evicts the least recently used when memory runs short', async () => {
    const { images, pending, closed, tick, load } = setup()
    // Each full decode here is 2048 x 2048 x 4 = 16 MB, so 40 of them pass the budget.
    for (let i = 0; i < 40; i++) {
      images.get(`i${i}`, 1500)
      tick(100_000)
      while (pending.some(({ width }) => width === null)) {
        const next = pending.splice(pending.findIndex(({ width }) => width === null), 1)[0]
        next.finish()
        await settle()
      }
    }
    expect(closed.length).toBeGreaterThan(0)
    expect(closed[0]).toMatchObject({ src: 'i0' })

    // What was evicted loads again when it's needed.
    const before = load.mock.calls.length
    expect(images.get('i0', 1500)).toBeNull()
    expect(load.mock.calls.length).toBe(before + 1)
  })

  it('never evicts what is in use, even over budget', async () => {
    const { images, pending, closed } = setup()
    for (let i = 0; i < 40; i++) {
      images.get(`i${i}`, 1500)
      while (pending.length > 0) {
        pending.shift()!.finish()
        await settle()
      }
    }
    expect(closed).toEqual([])
  })

  it('closes everything when the board closes, including what arrives late', async () => {
    const { images, pending, closed } = setup()
    images.get('a', 100)
    images.get('b', 100)
    pending[0].finish()
    await settle()
    images.destroy()
    expect(closed).toHaveLength(1)
    pending[1].finish()
    await settle()
    expect(closed).toHaveLength(2)
  })
})
