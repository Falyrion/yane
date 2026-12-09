import { describe, expect, it } from 'vitest'
import { bodyHeight, laneTop, layoutBars, MIN_BAR_WIDTH } from './layout'
import { placeItem, readItems, type PlacedItem, type TimelineItem } from './items'
import type { TimelineRange } from './scales'

// 10 px per day, starting on day 0, 1000 px wide.
const range: TimelineRange = { start: 0, end: 100, pxPerDay: 10, width: 1000 }

function item(id: string, title: string, start: string, end: string, lane = 0): TimelineItem {
  return { id, title, start, end, lane, color: 'blue' }
}

function place(...items: TimelineItem[]): PlacedItem[] {
  return items.map((entry) => placeItem(entry)!)
}

// 1970-01-01 is day 0, so these dates sit at known positions.
describe('bars', () => {
  it('spans its days, the end day included', () => {
    const [bar] = layoutBars(place(item('a', 'Alpha', '1970-01-02', '1970-01-11')), range)
    expect(bar.left).toBe(10)
    expect(bar.width).toBe(100)
    expect(bar.top).toBe(laneTop(0))
  })

  it('puts the name inside, beside, or nowhere', () => {
    const bars = layoutBars(
      place(
        item('wide', 'Wide enough', '1970-01-01', '1970-01-12'),
        item('short', 'Short', '1970-01-21', '1970-01-21'),
        item('crowded', 'Crowded', '1970-02-01', '1970-02-01', 1),
        item('next', 'Next', '1970-02-03', '1970-02-10', 1),
      ),
      range,
    )
    const byId = Object.fromEntries(bars.map((bar) => [bar.item.id, bar]))
    expect(byId.wide.labelInside).toBe(true)
    expect(byId.short.labelInside).toBe(false)
    expect(byId.short.labelOutside).toBe(true)
    expect(byId.crowded.labelInside).toBe(false)
    expect(byId.crowded.labelOutside).toBe(false)
  })

  it('makes room for the link icon of a linked item', () => {
    // 'Alpha' needs 39 px, plus 24 px of padding: it just fits in 70 px, but not with the icon.
    const plain = item('plain', 'Alpha', '1970-01-01', '1970-01-07')
    const linked = { ...item('linked', 'Alpha', '1970-01-01', '1970-01-07', 1), pageId: 'p' }
    const unnamed = { ...item('unnamed', '', '1970-01-01', '1970-01-07', 2), pageId: 'p' }
    const [a, b, c] = layoutBars(place(plain, linked, unnamed), range)
    expect(a.labelInside).toBe(true)
    expect(b.labelInside).toBe(false)
    expect(b.labelOutside).toBe(true)
    expect(c.labelInside).toBe(true) // just the icon
  })

  it('keeps tiny items visible and clips items at the edges', () => {
    const tiny: TimelineRange = { ...range, pxPerDay: 0.01, width: 1 }
    const [bar] = layoutBars(place(item('a', 'A', '1970-01-01', '1970-01-01')), { ...tiny, width: 500 })
    expect(bar.width).toBe(MIN_BAR_WIDTH)

    const bars = layoutBars(
      place(item('before', 'Before', '1969-12-20', '1970-01-05'), item('gone', 'Gone', '1971-01-01', '1971-02-01')),
      range,
    )
    expect(bars).toHaveLength(1)
    expect(bars[0].left).toBe(0)
    expect(bars[0].width).toBe(50)
  })

  it('makes room for every row', () => {
    expect(bodyHeight(0)).toBe(bodyHeight(4))
    expect(bodyHeight(6)).toBeGreaterThan(bodyHeight(4))
  })
})

describe('stored items', () => {
  it('drops entries that are not items and repairs the rest', () => {
    const items = readItems([
      { id: 'a', title: 'Ok', start: '-3299', end: '-1199', lane: 2.7, color: 'pink' },
      { id: 'a', title: 'Same id', start: '2026', end: '2026', color: 'nope' },
      { title: 'Bad date', start: '2026-02-30', end: '2026' },
      'junk',
    ])
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ id: 'a', lane: 2, color: 'pink' })
    expect(items[1].id).not.toBe('a')
    expect(items[1].color).toBe('blue')
    expect(readItems('nope')).toEqual([])
  })

  it('keeps a linked page, and only a real one', () => {
    const items = readItems([
      { id: 'a', title: 'A', start: '2026', end: '2026', pageId: 'page-1' },
      { id: 'b', title: 'B', start: '2026', end: '2026', pageId: '' },
      { id: 'c', title: 'C', start: '2026', end: '2026', pageId: 42 },
    ])
    expect(items[0].pageId).toBe('page-1')
    expect('pageId' in items[1]).toBe(false)
    expect('pageId' in items[2]).toBe(false)
  })

  it('reads an end before the start the other way round', () => {
    const placed = placeItem(item('a', 'A', '1970-01-11', '1970-01-02'))!
    expect(placed.startDay).toBe(1)
    expect(placed.endDay).toBe(11)
  })
})
