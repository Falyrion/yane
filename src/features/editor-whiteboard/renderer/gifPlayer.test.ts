import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GifWriter } from 'omggif'
import { GifPlayer } from '@/features/editor-whiteboard/renderer/gifPlayer'

// Canvases don't exist here, and the player only needs somewhere to put its frames.
class FakeCanvas {
  constructor(readonly width: number, readonly height: number) {}
  getContext() {
    return { putImageData() {} }
  }
}

class FakeImageData {
  constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
}

// A 2×2 GIF with `count` frames, each `delay` hundredths of a second. A null loop
// count leaves it out, so the GIF runs once.
function gif(count: number, { delay = 10, loop = 0 as number | null } = {}): Uint8Array {
  const buffer = new Uint8Array(4096)
  const writer = new GifWriter(buffer, 2, 2, { palette: [0xff0000, 0x00ff00], loop: loop ?? undefined })
  for (let i = 0; i < count; i++) writer.addFrame(0, 0, 2, 2, new Array<number>(4).fill(i % 2), { delay })
  return buffer.slice(0, writer.end())
}

function setup(files: Record<string, Uint8Array>) {
  const reported: string[][] = []
  const load = vi.fn(async (src: string) => {
    const file = files[src]
    if (!file) throw new Error('no such file')
    return file
  })
  const player = new GifPlayer(load, (srcs) => reported.push([...srcs].sort()), () => Date.now())
  return { player, load, reported }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('OffscreenCanvas', FakeCanvas)
  vi.stubGlobal('ImageData', FakeImageData)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('GifPlayer', () => {
  it('has a frame once the file has loaded, and reports it', async () => {
    const { player, reported } = setup({ 'a.gif': gif(3) })
    player.show(['a.gif'])
    expect(player.frame('a.gif')).toBeNull()

    await vi.advanceTimersByTimeAsync(0)
    expect(player.frame('a.gif')).toBeInstanceOf(FakeCanvas)
    expect(reported).toEqual([['a.gif']])
    player.destroy()
  })

  it('reports each new frame when it is due', async () => {
    const { player, reported } = setup({ 'a.gif': gif(3, { delay: 10 }) })
    player.show(['a.gif'])
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(99)
    expect(reported).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(reported).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(100)
    expect(reported).toHaveLength(3)
    player.destroy()
  })

  it('stops on the last frame of a GIF that runs once', async () => {
    const { player, reported } = setup({ 'a.gif': gif(2, { loop: null }) })
    player.show(['a.gif'])
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(1000)
    expect(reported).toHaveLength(2) // the first frame, then the second, and no more
    expect(player.frame('a.gif')).not.toBeNull()
    player.destroy()
  })

  it('leaves a GIF with one frame, or one it cannot read, as a still', async () => {
    const { player, load } = setup({ 'still.gif': gif(1), 'broken.gif': new Uint8Array([1, 2, 3]) })
    player.show(['still.gif', 'broken.gif', 'gone.gif'])
    await vi.advanceTimersByTimeAsync(0)
    expect(player.frame('still.gif')).toBeNull()
    expect(player.frame('broken.gif')).toBeNull()
    expect(player.frame('gone.gif')).toBeNull()

    // And doesn't try them again.
    player.show(['still.gif', 'broken.gif', 'gone.gif'])
    await vi.advanceTimersByTimeAsync(0)
    expect(load).toHaveBeenCalledTimes(3)
    player.destroy()
  })

  it('plays only the first eight it is shown', async () => {
    const files: Record<string, Uint8Array> = {}
    for (let i = 0; i < 10; i++) files[`${i}.gif`] = gif(2)
    const { player } = setup(files)
    player.show(Object.keys(files))
    await vi.advanceTimersByTimeAsync(0)
    expect(Object.keys(files).filter((src) => player.frame(src))).toHaveLength(8)
    expect(player.frame('9.gif')).toBeNull()
    player.destroy()
  })

  it('stops a GIF that is no longer shown, and keeps its file for when it comes back', async () => {
    const { player, load, reported } = setup({ 'a.gif': gif(3) })
    player.show(['a.gif'])
    await vi.advanceTimersByTimeAsync(0)
    player.show([])
    expect(player.frame('a.gif')).toBeNull()
    await vi.advanceTimersByTimeAsync(1000)
    expect(reported).toHaveLength(1)

    player.show(['a.gif'])
    await vi.advanceTimersByTimeAsync(0)
    expect(player.frame('a.gif')).not.toBeNull()
    expect(load).toHaveBeenCalledTimes(1)
    player.destroy()
  })
})
