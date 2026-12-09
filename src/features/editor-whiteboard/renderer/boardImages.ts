import type { ImageProvider } from '@/features/editor-whiteboard/items/types'

// Decoded images for one open board, in memory only. Each image is decoded at a size
// close to how it's shown, so a wall of small thumbnails costs little, and it's decoded
// again at a bigger size if the view zooms in. The least recently used go first when
// memory runs short. Tiles keep their own pixels, so that doesn't change what's on
// screen until a tile is drawn again.

export interface LoadedImage {
  source: CanvasImageSource
  // Size of `source` in pixels.
  width: number
  height: number
  // Full width of the file, so a bigger decode is never asked for when none exists.
  naturalWidth: number
}

// Loads a file, decoded to `targetWidth` pixels wide, or at full size for null. Rejects
// if the file can't be loaded.
export type ImageLoader = (src: string, targetWidth: number | null) => Promise<LoadedImage>

const DECODE_WIDTHS = [256, 512, 1024] // above these, the full file
const MIN_LOAD_PX = 16 // too small on screen to be worth decoding at all
const MEMORY_BUDGET_BYTES = 512 * 1024 * 1024
const RECENTLY_USED_MS = 2000 // never evicted, or a full view would reload itself forever
const MAX_LOADING = 4
const NOTIFY_AFTER_MS = 16 // loaded images are reported in batches, not one tile rebuild each

interface Entry {
  image: LoadedImage | null
  missing: boolean
  loadingWidth: number | null | undefined // undefined when nothing is loading
  lastUsed: number
}

export class BoardImages implements ImageProvider {
  private readonly entries = new Map<string, Entry>() // least recently used first
  private readonly queue: { src: string, width: number | null }[] = []
  private readonly loaded = new Set<string>()
  private loading = 0
  private bytes = 0
  private notifyTimer: ReturnType<typeof setTimeout> | undefined
  private destroyed = false

  constructor(
    private readonly load: ImageLoader,
    // These images can now be drawn better than they were.
    private readonly onLoaded: (srcs: Set<string>) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get(src: string, pixelWidth: number): CanvasImageSource | 'missing' | null {
    let entry = this.entries.get(src)
    if (entry) {
      this.entries.delete(src)
      this.entries.set(src, entry)
    }

    if (!entry) {
      if (pixelWidth < MIN_LOAD_PX) return null
      entry = { image: null, missing: false, loadingWidth: undefined, lastUsed: 0 }
      this.entries.set(src, entry)
    }
    entry.lastUsed = this.now()
    if (entry.missing) return 'missing'

    if (pixelWidth >= MIN_LOAD_PX) this.requestIfBigger(src, entry, pixelWidth)
    return entry.image?.source ?? null
  }

  destroy(): void {
    this.destroyed = true
    clearTimeout(this.notifyTimer)
    for (const entry of this.entries.values()) this.release(entry)
    this.entries.clear()
    this.queue.length = 0
  }

  private requestIfBigger(src: string, entry: Entry, pixelWidth: number) {
    const width = DECODE_WIDTHS.find((candidate) => candidate >= pixelWidth) ?? null
    const { image, loadingWidth } = entry
    if (image && (width === null ? image.width >= image.naturalWidth : image.width >= Math.min(width, image.naturalWidth))) return
    // Something at least this big is already on its way.
    if (loadingWidth === null || (loadingWidth !== undefined && width !== null && loadingWidth >= width)) return

    entry.loadingWidth = width
    this.queue.push({ src, width })
    this.pump()
  }

  // What was asked for most recently is what's on screen now, so it goes first.
  private pump() {
    while (this.loading < MAX_LOADING && this.queue.length > 0) {
      const { src, width } = this.queue.pop()!
      this.loading++
      void this.load(src, width).then(
        (image) => this.finish(src, width, image),
        () => this.finish(src, width, null),
      )
    }
  }

  private finish(src: string, width: number | null, image: LoadedImage | null) {
    this.loading--
    if (this.destroyed) {
      if (image) this.close(image)
      return
    }

    const entry = this.entries.get(src)
    if (!entry) {
      if (image) this.close(image)
    } else {
      if (entry.loadingWidth === width) entry.loadingWidth = undefined
      if (image) {
        this.release(entry)
        entry.image = image
        this.bytes += sizeOf(image)
        this.evict()
      } else if (!entry.image) {
        entry.missing = true
      }
      this.report(src)
    }
    this.pump()
  }

  private evict() {
    if (this.bytes <= MEMORY_BUDGET_BYTES) return
    const cutoff = this.now() - RECENTLY_USED_MS
    for (const [src, entry] of this.entries) {
      if (this.bytes <= MEMORY_BUDGET_BYTES) break
      if (entry.lastUsed >= cutoff || entry.loadingWidth !== undefined) continue
      this.release(entry)
      this.entries.delete(src)
    }
  }

  private release(entry: Entry) {
    if (!entry.image) return
    this.bytes -= sizeOf(entry.image)
    this.close(entry.image)
    entry.image = null
  }

  private close({ source }: LoadedImage) {
    if ('close' in source) source.close()
  }

  private report(src: string) {
    this.loaded.add(src)
    this.notifyTimer ??= setTimeout(() => {
      this.notifyTimer = undefined
      const srcs = new Set(this.loaded)
      this.loaded.clear()
      this.onLoaded(srcs)
    }, NOTIFY_AFTER_MS)
  }
}

const sizeOf = (image: LoadedImage) => image.width * image.height * 4
