// -----------------------------------------------------------------------------
// Timeline items: what the timeline block stores in the note, and reading it back
// -----------------------------------------------------------------------------

import { dayAfter, firstDay, parseDate, rangeLabel, type TimelineDate } from './dates'

// Each color with the translation key of its name.
export const TIMELINE_COLORS = [
  { id: 'blue', name: 'common.colors.blue', value: '#2563a8' },
  { id: 'purple', name: 'common.colors.purple', value: '#4f46c2' },
  { id: 'pink', name: 'common.colors.pink', value: '#a8366f' },
  { id: 'orange', name: 'common.colors.orange', value: '#a85a14' },
  { id: 'green', name: 'common.colors.green', value: '#2e7d4f' },
  { id: 'teal', name: 'common.colors.teal', value: '#17767a' },
] as const

export type TimelineColor = (typeof TIMELINE_COLORS)[number]['id']

const COLOR_IDS = new Set<string>(TIMELINE_COLORS.map((color) => color.id))

export function colorValue(color: TimelineColor): string {
  return TIMELINE_COLORS.find((entry) => entry.id === color)?.value ?? TIMELINE_COLORS[0].value
}

// One bar on the timeline, as stored in the node's `items` attribute. Dates are
// stored text (see dates.ts); `end` is part of the item.
export interface TimelineItem {
  id: string
  title: string
  start: string
  end: string
  // The row the item sits in, from 0 at the top.
  lane: number
  color: TimelineColor
  // A page the item opens on double-click, by uuid only: its title and icon are
  // looked up when shown, so a rename shows straight away. Absent when unlinked.
  pageId?: string
}

// An item with its dates read: the days it covers, [startDay, endDay).
export interface PlacedItem {
  item: TimelineItem
  start: TimelineDate
  end: TimelineDate
  startDay: number
  endDay: number
}

// The most rows a timeline keeps; anything below is moved up to the last one.
const MAX_LANE = 99

// Reads the stored `items` attribute (from the note, or HTML on paste). Entries
// that aren't items are dropped, so a damaged value never breaks the block.
export function readItems(value: unknown): TimelineItem[] {
  if (!Array.isArray(value)) return []
  const items: TimelineItem[] = []
  const ids = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Record<string, unknown>
    const start = parseDate(raw.start)
    const end = parseDate(raw.end)
    if (!start || !end) continue
    let id = typeof raw.id === 'string' && raw.id ? raw.id : newItemId()
    if (ids.has(id)) id = newItemId()
    ids.add(id)
    const lane = typeof raw.lane === 'number' && Number.isFinite(raw.lane) ? Math.min(MAX_LANE, Math.max(0, Math.floor(raw.lane))) : 0
    items.push({
      id,
      title: typeof raw.title === 'string' ? raw.title : '',
      start: raw.start as string,
      end: raw.end as string,
      lane,
      color: typeof raw.color === 'string' && COLOR_IDS.has(raw.color) ? (raw.color as TimelineColor) : 'blue',
      ...(typeof raw.pageId === 'string' && raw.pageId ? { pageId: raw.pageId } : {}),
    })
  }
  return items
}

// Reads the `items` attribute from its HTML form (a JSON string).
export function readItemsJson(text: string | null): TimelineItem[] {
  if (!text) return []
  try {
    return readItems(JSON.parse(text))
  } catch {
    return []
  }
}

// The days an item covers. An end before the start is read as the other way round.
export function placeItem(item: TimelineItem): PlacedItem | null {
  const a = parseDate(item.start)
  const b = parseDate(item.end)
  if (!a || !b) return null
  const [start, end] = firstDay(a) <= firstDay(b) ? [a, b] : [b, a]
  return { item, start, end, startDay: firstDay(start), endDay: Math.max(dayAfter(end), dayAfter(start)) }
}

// The item's dates as people write them: "Oct 26 – Nov 24, 2026".
export function itemDates(item: TimelineItem): string {
  const placed = placeItem(item)
  return placed ? rangeLabel(placed.start, placed.end) : ''
}

// Row below the lowest one in use.
export function nextLane(items: TimelineItem[]): number {
  return Math.min(MAX_LANE, items.reduce((lane, item) => Math.max(lane, item.lane + 1), 0))
}

export function newItemId(): string {
  return crypto.randomUUID()
}
