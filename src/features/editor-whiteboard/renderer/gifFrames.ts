import { GifReader } from 'omggif'

// An animated GIF, decoded one frame at a time. Each frame only paints over part of
// the picture, so they're drawn in order onto one buffer the size of the GIF: memory
// stays at a frame or two however long the animation is, and a frame costs one decode.

// What browsers do with a delay this short, which old GIFs use to mean "as fast as
// you can": they slow it down, or a few would spin.
const MIN_DELAY_CS = 2
const SHORT_DELAY_CS = 10

export class GifFrames {
  readonly width: number
  readonly height: number
  readonly frameCount: number
  // How many times the animation runs through, Infinity for forever.
  readonly plays: number
  // The picture as of the current frame, RGBA. Changed in place by next().
  readonly pixels: Uint8ClampedArray<ArrayBuffer>

  private readonly reader: GifReader
  private index = -1
  private saved: Uint8ClampedArray<ArrayBuffer> | null = null // the picture before a frame to be undone

  // Throws if the bytes aren't a GIF it can read.
  constructor(bytes: Uint8Array) {
    this.reader = new GifReader(bytes)
    this.width = this.reader.width
    this.height = this.reader.height
    this.frameCount = this.reader.numFrames()
    if (this.frameCount === 0 || this.width === 0 || this.height === 0) throw new Error('empty GIF')
    this.pixels = new Uint8ClampedArray(this.width * this.height * 4)

    // No loop count means it runs once, and 0 means forever. Otherwise it repeats that
    // many times after the first run, as browsers play it.
    const loops = this.reader.loopCount() as number | null
    this.plays = loops === null ? 1 : loops === 0 ? Infinity : loops + 1
  }

  // The frame on show, or -1 before the first.
  get current(): number {
    return this.index
  }

  // How long a frame stays on show, in milliseconds.
  delay(frame: number): number {
    const delay = this.reader.frameInfo(frame).delay
    return (delay < MIN_DELAY_CS ? SHORT_DELAY_CS : delay) * 10
  }

  // Draws the next frame, going back to the first after the last.
  next(): void {
    const next = this.index + 1 < this.frameCount ? this.index + 1 : 0
    if (next === 0) {
      this.pixels.fill(0)
      this.saved = null
    } else {
      this.dispose(this.index)
    }

    // A frame that's undone afterwards needs what was there before it.
    if (this.reader.frameInfo(next).disposal === 3) {
      this.saved ??= new Uint8ClampedArray(this.pixels.length)
      this.saved.set(this.pixels)
    }
    this.reader.decodeAndBlitFrameRGBA(next, this.pixels)
    this.index = next
  }

  // Clears up after a frame, as it asks, before the next one is drawn over it.
  private dispose(frame: number) {
    const { x, y, width, height, disposal } = this.reader.frameInfo(frame)
    if (disposal === 2) {
      // Back to the background, which browsers show as transparent.
      for (let row = Math.max(y, 0); row < Math.min(y + height, this.height); row++) {
        const start = (row * this.width + Math.max(x, 0)) * 4
        const end = (row * this.width + Math.min(x + width, this.width)) * 4
        if (end > start) this.pixels.fill(0, start, end)
      }
    } else if (disposal === 3 && this.saved) {
      this.pixels.set(this.saved)
    }
  }
}
