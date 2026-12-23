import { describe, expect, it } from 'vitest'
import { compareSortKeys, isSortKey, sortKeyBetween } from './sortKey'

describe('sortKeyBetween', () => {
  it('starts at a0 and counts up and down at the ends, keeping keys short', () => {
    expect(sortKeyBetween(null, null)).toBe('a0')
    expect(sortKeyBetween('a0', null)).toBe('a1')
    expect(sortKeyBetween('a9', null)).toBe('aA')
    expect(sortKeyBetween('az', null)).toBe('b00')
    expect(sortKeyBetween(null, 'a0')).toBe('Zz')
    expect(sortKeyBetween(null, 'Z0')).toBe('Yzz')
  })

  it('puts a fraction between neighbours', () => {
    expect(sortKeyBetween('a0', 'a1')).toBe('a0V')
    expect(sortKeyBetween('a0', 'a0V')).toBe('a0G')
    expect(sortKeyBetween('a0V', 'a1')).toBe('a0l')
    expect(sortKeyBetween('a0', 'a2')).toBe('a1')
  })

  it('keeps finding room when items go in at the same place again and again', () => {
    // Always right after the first: the worst case for key length.
    const keys = ['a0', 'a1']
    for (let i = 0; i < 500; i++) keys.splice(1, 0, sortKeyBetween(keys[0], keys[1]))
    expect([...keys].sort(compareSortKeys)).toEqual(keys)
    expect(new Set(keys).size).toBe(keys.length)
    expect(Math.max(...keys.map((k) => k.length))).toBeLessThan(100)
  })

  it('stays in order when appending and prepending many times', () => {
    let first = sortKeyBetween(null, null)
    let last = first
    const keys = [first]
    for (let i = 0; i < 5000; i++) {
      last = sortKeyBetween(last, null)
      first = sortKeyBetween(null, first)
      keys.push(last)
      keys.unshift(first)
    }
    expect([...keys].sort(compareSortKeys)).toEqual(keys)
    expect(keys.every(isSortKey)).toBe(true)
  })

  it('makes keys the database accepts', () => {
    // Inserts at the start, the end and in between, in a fixed but mixed pattern.
    const keys = [sortKeyBetween(null, null)]
    for (let i = 0; i < 300; i++) {
      const at = (i * 7) % (keys.length + 1)
      keys.splice(at, 0, sortKeyBetween(keys[at - 1] ?? null, keys[at] ?? null))
    }
    expect([...keys].sort(compareSortKeys)).toEqual(keys)
    for (const key of keys) expect(key).toMatch(/^[0-9A-Za-z]{1,256}$/)
  })

  it('refuses bounds that are out of order or not keys', () => {
    expect(() => sortKeyBetween('a1', 'a0')).toThrow()
    expect(() => sortKeyBetween('a1', 'a1')).toThrow()
    expect(() => sortKeyBetween('a10', null)).toThrow() // a trailing zero
    expect(() => sortKeyBetween('-', null)).toThrow()
    expect(() => sortKeyBetween(null, 'b0')).toThrow() // integer part too short
  })
})

describe('compareSortKeys', () => {
  it('compares code unit by code unit, not by locale', () => {
    expect(['a', 'B', 'b', 'A', '0'].sort(compareSortKeys)).toEqual(['0', 'A', 'B', 'a', 'b'])
  })
})
