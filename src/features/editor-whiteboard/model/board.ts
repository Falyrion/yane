import { hitTestItem, itemBounds } from '@/features/editor-whiteboard/items/registry'
import { SpatialIndex } from '@/features/editor-whiteboard/model/spatialIndex'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import type { Box } from '@/features/editor-whiteboard/model/geometry'
import type { BoardSettings, Scene } from '@/features/editor-whiteboard/model/scene'

// A live board: the scene plus what makes it fast to work with. All of it is plain
// data outside Vue's reactivity, since a board can hold 50,000 items.
//
// Z-order is the position in scene.items, bottom first. An item the build can't work
// with (see itemBounds) keeps its position but is otherwise left alone.

// One change to a board. Every edit is one of these, so undo, redo and dirty
// tracking all share one path. `index` is always where the item ends up, and lists
// of entries are in ascending index order.
export type BoardOp =
  | { kind: 'add', entries: { index: number, item: BoardItem }[] }
  | { kind: 'remove', ids: string[] }
  | { kind: 'replace', items: BoardItem[] }
  | { kind: 'reorder', entries: { id: string, index: number }[] }
  | { kind: 'settings', settings: BoardSettings }
  | { kind: 'batch', ops: BoardOp[] }

export interface OpResult {
  inverse: BoardOp
  changed: Box[] // every world area that looks different now
}

type BoardListener = (changed: Box[]) => void

const HISTORY_LIMIT = 500
const EVERYWHERE: Box = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity }

// Merges entries into the array in place, walking from the back so nothing moves
// twice. Each entry ends up at its index, and the rest keep their order.
function mergeInto<T>(array: T[], entries: { index: number, value: T }[]) {
  let read = array.length - 1
  let next = entries.length - 1
  array.length += entries.length
  for (let write = array.length - 1; next >= 0; write--) {
    if (write === entries[next].index) array[write] = entries[next--].value
    else array[write] = array[read--]
  }
}

// Removes the given positions (ascending) in place.
function removeFrom<T>(array: T[], positions: number[]) {
  let write = positions[0]
  let next = 0
  for (let read = write; read < array.length; read++) {
    if (next < positions.length && read === positions[next]) next++
    else array[write++] = array[read]
  }
  array.length = write
}

export class Board {
  private readonly items: BoardItem[]
  private readonly ranks = new Map<string, number>() // id -> position in items
  private readonly index = new SpatialIndex()
  private readonly inert = new WeakSet<object>() // kept in place, never touched
  private readonly undoStack: BoardOp[] = []
  private readonly redoStack: BoardOp[] = []
  private readonly listeners = new Set<BoardListener>()

  constructor(readonly scene: Scene) {
    this.items = scene.items
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i]
      const bounds = itemBounds(item)
      // A repeated id can't be told apart, so only the first one is live.
      if (!bounds || this.ranks.has(item.id)) {
        if (item && typeof item === 'object') this.inert.add(item)
        continue
      }
      this.ranks.set(item.id, i)
      this.index.set(item.id, bounds)
    }
  }

  get liveCount(): number {
    return this.ranks.size
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  get(id: string): BoardItem | undefined {
    const rank = this.ranks.get(id)
    return rank === undefined ? undefined : this.items[rank]
  }

  // An item's place in the z-order, bottom first.
  rankOf(id: string): number | undefined {
    return this.ranks.get(id)
  }

  // The ids of every item an edit can touch.
  liveIds(): string[] {
    return [...this.ranks.keys()]
  }

  // The items whose box meets `box`, in z-order.
  itemsIn(box: Box): BoardItem[] {
    const ids = this.index.query(box)
    const ranks = new Int32Array(ids.length)
    for (let i = 0; i < ids.length; i++) ranks[i] = this.ranks.get(ids[i])!
    ranks.sort()
    const out = new Array<BoardItem>(ranks.length)
    for (let i = 0; i < ranks.length; i++) out[i] = this.items[ranks[i]]
    return out
  }

  // The top item at a world point that `skip` doesn't rule out, or null.
  hitTest(x: number, y: number, tolerance: number, skip?: (item: BoardItem) => boolean): BoardItem | null {
    const candidates = this.itemsIn({ x0: x - tolerance, y0: y - tolerance, x1: x + tolerance, y1: y + tolerance })
    for (let i = candidates.length - 1; i >= 0; i--) {
      if (skip?.(candidates[i])) continue
      if (hitTestItem(candidates[i], x, y, tolerance)) return candidates[i]
    }
    return null
  }

  // The box around every live item, or null on an empty board.
  extent(): Box | null {
    return this.index.extent()
  }

  subscribe(listener: BoardListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  // Makes an edit that can be undone.
  apply(op: BoardOp): void {
    const { inverse, changed } = this.applyOp(op)
    if (changed.length === 0) return
    this.undoStack.push(inverse)
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift()
    this.redoStack.length = 0
    this.notify(changed)
  }

  undo(): void {
    const op = this.undoStack.pop()
    if (!op) return
    const { inverse, changed } = this.applyOp(op)
    this.redoStack.push(inverse)
    this.notify(changed)
  }

  redo(): void {
    const op = this.redoStack.pop()
    if (!op) return
    const { inverse, changed } = this.applyOp(op)
    this.undoStack.push(inverse)
    this.notify(changed)
  }

  private notify(changed: Box[]) {
    for (const listener of this.listeners) listener(changed)
  }

  // Every change to the board's items goes through here.
  private applyOp(op: BoardOp): OpResult {
    switch (op.kind) {
      case 'add':
        return this.applyAdd(op.entries)
      case 'remove':
        return this.applyRemove(op.ids)
      case 'replace':
        return this.applyReplace(op.items)
      case 'reorder':
        return this.applyReorder(op.entries)
      case 'settings': {
        const previous = this.scene.settings
        this.scene.settings = op.settings
        return { inverse: { kind: 'settings', settings: previous }, changed: [EVERYWHERE] }
      }
      case 'batch': {
        const inverses: BoardOp[] = []
        const changed: Box[] = []
        for (const inner of op.ops) {
          const result = this.applyOp(inner)
          inverses.unshift(result.inverse)
          for (const box of result.changed) changed.push(box)
        }
        return { inverse: { kind: 'batch', ops: inverses }, changed }
      }
    }
  }

  private applyAdd(entries: { index: number, item: BoardItem }[]): OpResult {
    const changed: Box[] = []
    const boxes = new Map<string, Box>()
    // Checked up front, so a bad item leaves the board as it was.
    for (const { item } of entries) {
      const bounds = itemBounds(item)
      if (!bounds) throw new Error(`[board] can't add item ${item?.id}: it has no usable geometry`)
      if (this.ranks.has(item.id) || boxes.has(item.id)) throw new Error(`[board] item ${item.id} already exists`)
      boxes.set(item.id, bounds)
      changed.push(bounds)
    }

    mergeInto(this.items, entries.map(({ index, item }) => ({ index, value: item })))
    for (const [id, bounds] of boxes) this.index.set(id, bounds)
    if (entries.length > 0) this.reindexFrom(entries[0].index)
    return { inverse: { kind: 'remove', ids: entries.map(({ item }) => item.id) }, changed }
  }

  private applyRemove(ids: string[]): OpResult {
    const entries: { index: number, item: BoardItem }[] = []
    const changed: Box[] = []
    for (const id of ids) {
      const index = this.ranks.get(id)
      if (index === undefined) continue
      const item = this.items[index]
      entries.push({ index, item })
      changed.push(itemBounds(item)!)
    }
    entries.sort((a, b) => a.index - b.index)

    if (entries.length > 0) {
      removeFrom(this.items, entries.map((entry) => entry.index))
      for (const { item } of entries) {
        this.ranks.delete(item.id)
        this.index.delete(item.id)
      }
      this.reindexFrom(entries[0].index)
    }
    return { inverse: { kind: 'add', entries }, changed }
  }

  private applyReplace(items: BoardItem[]): OpResult {
    const previous: BoardItem[] = []
    const changed: Box[] = []
    const updates: { rank: number, item: BoardItem, bounds: Box }[] = []
    for (const item of items) {
      const rank = this.ranks.get(item.id)
      if (rank === undefined) continue
      const bounds = itemBounds(item)
      if (!bounds) throw new Error(`[board] can't update item ${item.id}: it has no usable geometry`)
      updates.push({ rank, item, bounds })
    }

    for (const { rank, item, bounds } of updates) {
      const before = this.items[rank]
      previous.push(before)
      changed.push(itemBounds(before)!, bounds)
      this.items[rank] = item
      this.index.set(item.id, bounds)
    }
    return { inverse: { kind: 'replace', items: previous }, changed }
  }

  // Takes the items out and puts them back at their new positions.
  private applyReorder(entries: { id: string, index: number }[]): OpResult {
    const live = entries.filter(({ id }) => this.ranks.has(id))
    const before = live.map(({ id }) => ({ id, index: this.ranks.get(id)! })).sort((a, b) => a.index - b.index)
    const changed = live.map(({ id }) => itemBounds(this.get(id)!)!)
    const moved = live.map(({ id, index }) => ({ index, value: this.get(id)! }))

    if (live.length > 0) {
      removeFrom(this.items, before.map(({ index }) => index))
      mergeInto(this.items, moved)
      this.reindexFrom(Math.min(before[0].index, live[0].index))
    }
    return { inverse: { kind: 'reorder', entries: before }, changed }
  }

  // Positions from `start` on have changed.
  private reindexFrom(start: number) {
    for (let i = start; i < this.items.length; i++) {
      const item = this.items[i]
      if (item && typeof item === 'object' && !this.inert.has(item)) this.ranks.set(item.id, i)
    }
  }
}
