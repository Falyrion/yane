// -----------------------------------------------------------------------------
// Dragging a bar: what an item becomes after being moved or resized by so many
// days, on a given scale
// -----------------------------------------------------------------------------

import {
  coarser,
  firstDay,
  formatDate,
  parseDate,
  precisionOf,
  shiftDate,
  truncateDate,
  civilDate,
  type DatePrecision,
  type TimelineDate,
} from './dates'
import type { TimelineItem } from './items'
import type { DragStep, Scale } from './scales'

// What a drag changes: the whole bar, or one of its ends.
export type DragMode = 'move' | 'start' | 'end'

const DAYS_PER_UNIT: Record<DatePrecision, number> = { day: 1, month: 365.2425 / 12, year: 365.2425 }

// The step a drag moves an item by: the scale's, or the item's own precision when
// that is coarser (a year-only item moves by whole years even on the days scale).
export function dragStep(scale: Scale, precision: DatePrecision): DragStep {
  const unit = coarser(scale.step.unit, precision)
  return { unit, size: unit === scale.step.unit ? scale.step.size : 1 }
}

// A distance in days as a whole number of steps, in the step's unit.
export function stepsFor(days: number, step: DragStep): number {
  return Math.round(days / (DAYS_PER_UNIT[step.unit] * step.size)) * step.size
}

// `date` moved to start no later than `limit` starts (for a start dragged past its end)
function notAfter(date: TimelineDate, limit: TimelineDate): TimelineDate {
  return firstDay(date) <= firstDay(limit) ? date : truncateDate(civilDate(firstDay(limit)), precisionOf(date))
}

// or no earlier (for an end dragged past its start).
function notBefore(date: TimelineDate, limit: TimelineDate): TimelineDate {
  return firstDay(date) >= firstDay(limit) ? date : truncateDate(civilDate(firstDay(limit)), precisionOf(date))
}

// The item after a drag of `days` (sideways) and `lanes` rows (down; moves only),
// with rows kept within 0…maxLane. Returns the item unchanged when its dates can't
// be read, or the move would leave the dates a timeline accepts.
export function dragItem(
  item: TimelineItem,
  mode: DragMode,
  days: number,
  lanes: number,
  scale: Scale,
  maxLane: number,
): TimelineItem {
  let start = parseDate(item.start)
  let end = parseDate(item.end)
  if (!start || !end) return item
  if (firstDay(start) > firstDay(end)) [start, end] = [end, start]

  if (mode === 'move') {
    const step = dragStep(scale, coarser(precisionOf(start), precisionOf(end)))
    const count = stepsFor(days, step)
    const movedStart = shiftDate(start, step.unit, count)
    const movedEnd = shiftDate(end, step.unit, count)
    if (!movedStart || !movedEnd) return item
    const lane = Math.min(maxLane, Math.max(0, item.lane + lanes))
    return { ...item, start: formatDate(movedStart), end: formatDate(movedEnd), lane }
  }

  const date = mode === 'start' ? start : end
  const step = dragStep(scale, precisionOf(date))
  const moved = shiftDate(date, step.unit, stepsFor(days, step))
  if (!moved) return item
  if (mode === 'start') return { ...item, start: formatDate(notAfter(moved, end)), end: formatDate(end) }
  return { ...item, start: formatDate(start), end: formatDate(notBefore(moved, start)) }
}
