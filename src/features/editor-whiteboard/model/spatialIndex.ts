import type { Box } from '@/features/editor-whiteboard/model/geometry'

const CELL = 2048 // world units per cell
const MAX_CELLS = 64 // an item spanning more than this is checked on every query instead
const KEY_OFFSET = 2 ** 25 // keeps a cell's two coordinates apart inside one number
const KEY_SCALE = 2 ** 26

interface Entry extends Box {
  id: string
  stamp: number // the last query that met this entry
  cells: number[] | null // the buckets it's in, or null if it's in `oversized`
}

const cellOf = (value: number) => Math.floor(value / CELL)
const keyOf = (col: number, row: number) => (col + KEY_OFFSET) * KEY_SCALE + row + KEY_OFFSET

// A sparse grid over an unbounded board: finds the items near a rectangle or point
// without looking at the rest. Answers in no particular order.
export class SpatialIndex {
  private entries = new Map<string, Entry>()
  private buckets = new Map<number, Entry[]>()
  private oversized = new Set<Entry>()
  private stamp = 0

  get size(): number {
    return this.entries.size
  }

  // Adds an item, or moves one already here.
  set(id: string, box: Box): void {
    this.delete(id)

    const col0 = cellOf(box.x0)
    const row0 = cellOf(box.y0)
    const col1 = cellOf(box.x1)
    const row1 = cellOf(box.y1)
    const entry: Entry = { id, x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1, stamp: 0, cells: null }
    this.entries.set(id, entry)

    if ((col1 - col0 + 1) * (row1 - row0 + 1) > MAX_CELLS) {
      this.oversized.add(entry)
      return
    }

    const cells: number[] = []
    for (let row = row0; row <= row1; row++) {
      for (let col = col0; col <= col1; col++) {
        const key = keyOf(col, row)
        const bucket = this.buckets.get(key)
        if (bucket) bucket.push(entry)
        else this.buckets.set(key, [entry])
        cells.push(key)
      }
    }
    entry.cells = cells
  }

  delete(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.delete(id)

    if (!entry.cells) {
      this.oversized.delete(entry)
      return
    }
    for (const key of entry.cells) {
      const bucket = this.buckets.get(key)!
      if (bucket.length === 1) {
        this.buckets.delete(key)
        continue
      }
      const at = bucket.indexOf(entry)
      bucket[at] = bucket[bucket.length - 1]
      bucket.pop()
    }
  }

  // The ids of the items whose box meets `box`.
  query(box: Box): string[] {
    const stamp = ++this.stamp
    const out: string[] = []
    const check = (entry: Entry) => {
      if (entry.stamp === stamp) return
      entry.stamp = stamp
      if (entry.x0 <= box.x1 && entry.x1 >= box.x0 && entry.y0 <= box.y1 && entry.y1 >= box.y0) out.push(entry.id)
    }

    const col0 = cellOf(box.x0)
    const row0 = cellOf(box.y0)
    const col1 = cellOf(box.x1)
    const row1 = cellOf(box.y1)
    // Zoomed far out, most cells in the rectangle are empty: walk the full ones instead.
    if ((col1 - col0 + 1) * (row1 - row0 + 1) > this.buckets.size) {
      for (const bucket of this.buckets.values()) bucket.forEach(check)
    } else {
      for (let row = row0; row <= row1; row++) {
        for (let col = col0; col <= col1; col++) {
          this.buckets.get(keyOf(col, row))?.forEach(check)
        }
      }
    }
    this.oversized.forEach(check)
    return out
  }

  // The box around everything, or null when empty.
  extent(): Box | null {
    if (this.entries.size === 0) return null
    const out: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    for (const entry of this.entries.values()) {
      if (entry.x0 < out.x0) out.x0 = entry.x0
      if (entry.y0 < out.y0) out.y0 = entry.y0
      if (entry.x1 > out.x1) out.x1 = entry.x1
      if (entry.y1 > out.y1) out.y1 = entry.y1
    }
    return out
  }
}
