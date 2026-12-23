import { describe, expect, it } from 'vitest'
import type { BoardItem } from '@/features/editor-whiteboard/items/types'
import { findItem } from './boardSearch'

const note = (id: string, text?: unknown, w: unknown = 100) => ({ id, type: 'stickyNote', x: 0, y: 0, w, h: 100, text }) as unknown as BoardItem

describe('findItem', () => {
  const items = [note('none'), note('one', 'The budget'), note('both', 'Budget for Müller'), note('again', 'muller budget')]

  it('finds the first item with the most of the words', () => {
    expect(findItem(items, 'budg mull')?.id).toBe('both')
    expect(findItem(items, 'budget zebra')?.id).toBe('one')
  })

  it('finds nothing without a match', () => {
    expect(findItem(items, 'udget')).toBeNull()
    expect(findItem(items, '')).toBeNull()
  })

  it('skips damaged items, which are never drawn', () => {
    expect(findItem([note('broken', 'budget', 'wide'), note('odd', 5), ...items], 'budget')?.id).toBe('one')
  })
})
