import { describe, expect, it } from 'vitest'
import { GifWriter } from 'omggif'
import { GifFrames } from '@/features/editor-whiteboard/renderer/gifFrames'

// Colors by palette index.
const PALETTE = [0xff0000, 0x00ff00, 0x0000ff, 0x000000]
const RED = [255, 0, 0, 255]
const GREEN = [0, 255, 0, 255]
const BLUE = [0, 0, 255, 255]
const CLEAR = [0, 0, 0, 0]
const TRANSPARENT = 3

interface TestFrame {
  x?: number
  y?: number
  w: number
  h: number
  color: number // palette index for every pixel
  delay?: number
  disposal?: number
}

// A 4×4 GIF made of the given frames.
function gif(frames: TestFrame[], loop?: number): Uint8Array {
  const buffer = new Uint8Array(4096)
  const writer = new GifWriter(buffer, 4, 4, { palette: PALETTE, loop })
  for (const { x = 0, y = 0, w, h, color, delay = 10, disposal = 0 } of frames) {
    writer.addFrame(x, y, w, h, new Array<number>(w * h).fill(color), { delay, disposal, transparent: TRANSPARENT })
  }
  return buffer.slice(0, writer.end())
}

const at = (frames: GifFrames, x: number, y: number) => Array.from(frames.pixels.slice((y * frames.width + x) * 4, (y * frames.width + x) * 4 + 4))

describe('GifFrames', () => {
  it('reads the size, the frames and how often it runs', () => {
    const frames = new GifFrames(gif([{ w: 4, h: 4, color: 0 }, { w: 4, h: 4, color: 1 }], 0))
    expect([frames.width, frames.height, frames.frameCount]).toEqual([4, 4, 2])
    expect(frames.plays).toBe(Infinity)
    expect(frames.current).toBe(-1)
  })

  it('runs once without a loop count, and repeats a given count after the first run', () => {
    expect(new GifFrames(gif([{ w: 4, h: 4, color: 0 }])).plays).toBe(1)
    expect(new GifFrames(gif([{ w: 4, h: 4, color: 0 }], 2)).plays).toBe(3)
  })

  it('draws each frame over the last', () => {
    const frames = new GifFrames(gif([{ w: 4, h: 4, color: 0 }, { x: 2, y: 2, w: 2, h: 2, color: 1 }], 0))
    frames.next()
    expect(at(frames, 3, 3)).toEqual(RED)
    frames.next()
    expect(frames.current).toBe(1)
    expect(at(frames, 3, 3)).toEqual(GREEN)
    expect(at(frames, 0, 0)).toEqual(RED)
  })

  it('leaves what is under a transparent frame', () => {
    const frames = new GifFrames(gif([{ w: 4, h: 4, color: 0 }, { w: 4, h: 4, color: TRANSPARENT }], 0))
    frames.next()
    frames.next()
    expect(at(frames, 1, 1)).toEqual(RED)
  })

  it('clears a frame that asks to go back to the background', () => {
    const frames = new GifFrames(gif([
      { w: 4, h: 4, color: 0 },
      { x: 0, y: 0, w: 2, h: 2, color: 1, disposal: 2 },
      { x: 3, y: 3, w: 1, h: 1, color: 2 },
    ], 0))
    frames.next()
    frames.next()
    expect(at(frames, 0, 0)).toEqual(GREEN)
    frames.next()
    expect(at(frames, 0, 0)).toEqual(CLEAR)
    expect(at(frames, 2, 2)).toEqual(RED)
    expect(at(frames, 3, 3)).toEqual(BLUE)
  })

  it('undoes a frame that asks to restore what was there before', () => {
    const frames = new GifFrames(gif([
      { w: 4, h: 4, color: 0 },
      { x: 0, y: 0, w: 2, h: 2, color: 1, disposal: 3 },
      { x: 3, y: 3, w: 1, h: 1, color: 2 },
    ], 0))
    frames.next()
    frames.next()
    frames.next()
    expect(at(frames, 0, 0)).toEqual(RED)
    expect(at(frames, 3, 3)).toEqual(BLUE)
  })

  it('starts over from a clear picture after the last frame', () => {
    const frames = new GifFrames(gif([{ x: 0, y: 0, w: 1, h: 1, color: 0 }, { x: 3, y: 3, w: 1, h: 1, color: 1 }], 0))
    frames.next()
    frames.next()
    frames.next()
    expect(frames.current).toBe(0)
    expect(at(frames, 0, 0)).toEqual(RED)
    expect(at(frames, 3, 3)).toEqual(CLEAR)
  })

  it('gives delays in milliseconds, slowing down the ones that are too short', () => {
    const frames = new GifFrames(gif([{ w: 4, h: 4, color: 0, delay: 5 }, { w: 4, h: 4, color: 1, delay: 0 }, { w: 4, h: 4, color: 1, delay: 1 }], 0))
    expect([frames.delay(0), frames.delay(1), frames.delay(2)]).toEqual([50, 100, 100])
  })

  it('throws on a file that is not a GIF', () => {
    expect(() => new GifFrames(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toThrow()
  })
})
