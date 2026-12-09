import { GifFrames } from '@/features/editor-whiteboard/renderer/gifFrames'

// Plays the animated GIFs on screen. The board's images are decoded once, to a still
// of their first frame, and drawn into cached tiles. While a GIF plays, this holds its
// current frame, which drawing uses in place of that still, and reports each new frame
// so the GIF's area can be drawn again.
//
// Only the biggest few on screen play at once, and none that's too big to decode
// frame by frame. The rest stay still on their first frame, as before.

// Loads a GIF file's bytes. Rejects if it can't be loaded.
export type GifLoader = (src: string) => Promise<Uint8Array>

const MAX_PLAYING = 8
const MAX_PIXELS = 4_000_000 // a frame bigger than this costs too much to decode each time
const MAX_STEPS = 10 // frames to catch up on at once before giving up and skipping ahead
const MAX_LAG_MS = 1000 // later than this, as after a pause, it carries on from now
const BYTES_BUDGET = 64 * 1024 * 1024 // files kept for when a GIF comes back into view
const HIDDEN_RETRY_MS = 500

interface Playing {
  frames: GifFrames | null // null while loading
  canvas: OffscreenCanvas | null
  context: OffscreenCanvasRenderingContext2D | null
  image: ImageData | null
  dueAt: number // when the next frame is due
  runs: number // times it has run through to the end
  done: boolean // it ran as many times as it asks, and stays on its last frame
}

export class GifPlayer {
  private readonly playing = new Map<string, Playing>()
  private readonly files = new Map<string, Uint8Array>() // least recently used first
  private filesBytes = 0
  private readonly unplayable = new Set<string>() // still, broken or too big
  private timer: ReturnType<typeof setTimeout> | undefined
  private destroyed = false

  constructor(
    private readonly load: GifLoader,
    // These GIFs show a different frame now.
    private readonly onFrames: (srcs: Set<string>) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  // The GIFs on screen, most important first. The first few that can play do, and any
  // others stop.
  show(srcs: Iterable<string>): void {
    const wanted = new Set<string>()
    for (const src of srcs) {
      if (wanted.size >= MAX_PLAYING) break
      if (!this.unplayable.has(src)) wanted.add(src)
    }
    for (const src of this.playing.keys()) {
      if (!wanted.has(src)) this.playing.delete(src)
    }
    for (const src of wanted) {
      if (!this.playing.has(src)) this.start(src)
    }
    this.schedule()
  }

  // The frame to draw for this file, or null to draw its still as usual.
  frame(src: string): CanvasImageSource | null {
    return this.playing.get(src)?.canvas ?? null
  }

  destroy(): void {
    this.destroyed = true
    clearTimeout(this.timer)
    this.playing.clear()
    this.files.clear()
  }

  private start(src: string) {
    const entry: Playing = { frames: null, canvas: null, context: null, image: null, dueAt: 0, runs: 0, done: false }
    this.playing.set(src, entry)
    void this.fileOf(src).then(
      (bytes) => {
        if (this.destroyed || this.playing.get(src) !== entry) return
        let frames: GifFrames
        try {
          frames = new GifFrames(bytes)
        } catch {
          this.giveUp(src)
          return
        }
        // A GIF with one frame looks the same as its still.
        if (frames.frameCount < 2 || frames.width * frames.height > MAX_PIXELS) {
          this.giveUp(src)
          return
        }
        entry.frames = frames
        entry.canvas = new OffscreenCanvas(frames.width, frames.height)
        entry.context = entry.canvas.getContext('2d')
        entry.image = new ImageData(frames.pixels, frames.width, frames.height)
        frames.next()
        this.render(entry)
        entry.dueAt = this.now() + frames.delay(0)
        // It starts over from the first frame, which may not be what was last drawn.
        this.onFrames(new Set([src]))
        this.schedule()
      },
      () => this.giveUp(src),
    )
  }

  private giveUp(src: string) {
    this.unplayable.add(src)
    this.playing.delete(src)
  }

  // A file's bytes, from memory if it was loaded before.
  private async fileOf(src: string): Promise<Uint8Array> {
    const kept = this.files.get(src)
    if (kept) {
      this.files.delete(src)
      this.files.set(src, kept)
      return kept
    }
    const bytes = await this.load(src)
    this.files.set(src, bytes)
    this.filesBytes += bytes.byteLength
    for (const [key, file] of this.files) {
      if (this.filesBytes <= BYTES_BUDGET || key === src) break
      this.files.delete(key)
      this.filesBytes -= file.byteLength
    }
    return bytes
  }

  // Waits for whichever frame is due first.
  private schedule() {
    if (this.destroyed) return
    clearTimeout(this.timer)
    this.timer = undefined
    let due = Infinity
    for (const entry of this.playing.values()) {
      if (entry.frames && !entry.done) due = Math.min(due, entry.dueAt)
    }
    if (due === Infinity) return
    this.timer = setTimeout(() => this.tick(), Math.max(0, due - this.now()))
  }

  private tick() {
    this.timer = undefined
    // Nothing is seen while the window is hidden, so nothing is decoded either.
    if (typeof document !== 'undefined' && document.hidden) {
      this.timer = setTimeout(() => this.tick(), HIDDEN_RETRY_MS)
      return
    }
    const now = this.now()
    const changed = new Set<string>()
    for (const [src, entry] of this.playing) {
      if (!entry.frames || entry.done) continue
      if (this.advance(entry, now)) {
        this.render(entry)
        changed.add(src)
      }
    }
    if (changed.size > 0) this.onFrames(changed)
    this.schedule()
  }

  // Steps through the frames that are due. Returns whether the picture changed.
  private advance(entry: Playing, now: number): boolean {
    const frames = entry.frames!
    if (now - entry.dueAt > MAX_LAG_MS) entry.dueAt = now
    let steps = 0
    while (now >= entry.dueAt && steps < MAX_STEPS) {
      if (frames.current === frames.frameCount - 1) {
        if (entry.runs + 1 >= frames.plays) {
          entry.done = true
          break
        }
        entry.runs++
      }
      frames.next()
      entry.dueAt += frames.delay(frames.current)
      steps++
    }
    if (steps === MAX_STEPS && now >= entry.dueAt) entry.dueAt = now + frames.delay(frames.current)
    return steps > 0
  }

  private render(entry: Playing) {
    entry.context?.putImageData(entry.image!, 0, 0)
  }
}
