import { describe, expect, it } from 'vitest'
import { dragItem, dragStep, stepsFor } from './drag'
import { scaleById } from './scales'
import type { TimelineItem } from './items'

function item(start: string, end: string, lane = 1): TimelineItem {
  return { id: 'a', title: 'A', start, end, lane, color: 'blue' }
}

describe('drag steps', () => {
  it('snaps to the scale, or to the item when it is less precise', () => {
    expect(dragStep(scaleById('days'), 'day')).toEqual({ unit: 'day', size: 1 })
    expect(dragStep(scaleById('days'), 'year')).toEqual({ unit: 'year', size: 1 })
    expect(dragStep(scaleById('years'), 'day')).toEqual({ unit: 'month', size: 1 })
    expect(dragStep(scaleById('100my'), 'year')).toEqual({ unit: 'year', size: 1e7 })
  })

  it('rounds a distance to whole steps', () => {
    expect(stepsFor(2.6, { unit: 'day', size: 1 })).toBe(3)
    expect(stepsFor(-45, { unit: 'month', size: 1 })).toBe(-1)
    expect(stepsFor(365.2425 * 23, { unit: 'year', size: 10 })).toBe(20)
  })
})

describe('dragging an item', () => {
  const days = scaleById('days')

  it('moves both dates and changes rows', () => {
    expect(dragItem(item('2026-10-26', '2026-11-24'), 'move', 3.4, 2, days, 5)).toMatchObject({
      start: '2026-10-29',
      end: '2026-11-27',
      lane: 3,
    })
  })

  it('keeps rows within the timeline', () => {
    expect(dragItem(item('2026-10-26', '2026-10-27'), 'move', 0, -5, days, 3).lane).toBe(0)
    expect(dragItem(item('2026-10-26', '2026-10-27'), 'move', 0, 9, days, 3).lane).toBe(3)
  })

  it('keeps the precision of each date', () => {
    // Year-only dates move by whole years, even on the days scale.
    expect(dragItem(item('-3299', '-1199'), 'move', 800, 0, days, 5)).toMatchObject({ start: '-3297', end: '-1197' })
    // Full dates on the years scale move by whole months, keeping the day.
    expect(dragItem(item('2026-01-31', '2026-03-15'), 'move', 31, 0, scaleById('years'), 5)).toMatchObject({
      start: '2026-02-28',
      end: '2026-04-15',
    })
  })

  it('moves across year 0 and through deep time', () => {
    expect(dragItem(item('-0001', '0001'), 'move', 365.2425 * 2, 0, scaleById('5y'), 5)).toMatchObject({
      start: '0001',
      end: '0003',
    })
    expect(dragItem(item('-65998000', '-65998000'), 'move', 365.2425 * 1e6, 0, scaleById('1my'), 5)).toMatchObject({
      start: '-64998000',
    })
  })

  it('resizes one end without passing the other', () => {
    expect(dragItem(item('2026-10-26', '2026-11-24'), 'end', 2, 0, days, 5)).toMatchObject({ end: '2026-11-26' })
    expect(dragItem(item('2026-10-26', '2026-11-24'), 'start', -6, 4, days, 5)).toMatchObject({
      start: '2026-10-20',
      lane: 1,
    })
    expect(dragItem(item('2026-10-26', '2026-11-24'), 'start', 60, 0, days, 5)).toMatchObject({ start: '2026-11-24' })
    expect(dragItem(item('2026-10-26', '2026-11-24'), 'end', -60, 0, days, 5)).toMatchObject({ end: '2026-10-26' })
  })

  it('stays put when the move would leave the dates a timeline accepts', () => {
    const old = item('-13999998000', '-13999998000')
    expect(dragItem(old, 'move', -365.2425 * 1e8, 0, scaleById('100my'), 5)).toBe(old)
  })
})
