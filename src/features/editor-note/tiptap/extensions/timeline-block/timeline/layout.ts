// -----------------------------------------------------------------------------
// Where each bar sits in the timeline's body, and where its name fits
// -----------------------------------------------------------------------------

import type { PlacedItem, TimelineItem } from './items'
import { xOfDay, type TimelineRange } from './scales'

export const LANE_HEIGHT = 40
export const BAR_HEIGHT = 28
// Space above the first row and below the last.
export const BODY_PADDING = 10
// The body always has room for this many rows, so an empty block isn't a sliver.
export const MIN_LANES = 4
// A bar never gets thinner than this, so an item stays visible on any scale.
export const MIN_BAR_WIDTH = 6
// Padding on each side of a name inside its bar.
const LABEL_PADDING = 12
// Gap between a bar and the name beside it.
const LABEL_GAP = 8
// The link icon after a linked item's name, and the gap before it.
export const LINK_ICON_WIDTH = 14
export const LINK_ICON_GAP = 5

export interface Bar {
  item: TimelineItem
  left: number
  width: number
  top: number
  // The name fits inside the bar.
  labelInside: boolean
  // It doesn't, but fits to the right of the bar before the next one in its row.
  labelOutside: boolean
}

// Rough width of a bar's name at 13px, for deciding where it goes.
export function estimateLabelWidth(title: string): number {
  return title.length * 7 + 4
}

export function laneTop(lane: number): number {
  return BODY_PADDING + lane * LANE_HEIGHT + (LANE_HEIGHT - BAR_HEIGHT) / 2
}

export function bodyHeight(lanes: number): number {
  return Math.max(MIN_LANES, lanes) * LANE_HEIGHT + 2 * BODY_PADDING
}

// Lays out every item that's at least partly in range. A name goes inside its bar
// if it fits, else beside it if there's room before the next bar in that row,
// else nowhere (the bar's tooltip still has it).
export function layoutBars(
  placed: PlacedItem[],
  range: TimelineRange,
  labelWidth: (title: string) => number = estimateLabelWidth,
): Bar[] {
  const boxes = placed
    .map((entry) => {
      const x0 = Math.max(0, xOfDay(range, entry.startDay))
      const x1 = Math.min(range.width, xOfDay(range, entry.endDay))
      if (x1 <= 0 || x0 >= range.width) return null
      const width = Math.max(MIN_BAR_WIDTH, x1 - x0)
      return { item: entry.item, left: Math.min(x0, range.width - width), width, top: laneTop(entry.item.lane) }
    })
    .filter((box): box is NonNullable<typeof box> => box !== null)

  return boxes.map((box) => {
    const title = box.item.title.trim()
    // The label is the name, with the link icon after it for a linked item.
    const linked = !!box.item.pageId
    const hasLabel = !!title || linked
    const needed = (title ? labelWidth(title) : 0) + (linked ? LINK_ICON_WIDTH + (title ? LINK_ICON_GAP : 0) : 0)
    const labelInside = hasLabel && box.width >= needed + 2 * LABEL_PADDING
    let nextLeft = range.width
    for (const other of boxes) {
      if (other.item.lane === box.item.lane && other.left > box.left) nextLeft = Math.min(nextLeft, other.left)
    }
    const labelOutside = hasLabel && !labelInside && nextLeft - (box.left + box.width + LABEL_GAP) >= needed
    return { ...box, labelInside, labelOutside }
  })
}
