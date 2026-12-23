import { describe, expect, it } from 'vitest'
import { findWords, typedWords } from './searchWords'

describe('typedWords', () => {
  it('folds case and accents, and drops repeats and signs', () => {
    expect(typedWords('Müller MULLER c++ "')).toEqual(['muller', 'c'])
    expect(typedWords(' ++ ')).toEqual([])
  })
})

describe('findWords', () => {
  it('finds words by their beginning and counts the wanted ones', () => {
    const { words, count } = findWords('Plans: a plan for Müller, unplanned', typedWords('plan mull zebra'))
    expect(words.map((word) => [word.start, word.end])).toEqual([[0, 5], [9, 13], [18, 24]])
    expect(count).toBe(2)
  })

  it('finds nothing when nothing is wanted', () => {
    expect(findWords('text', [])).toEqual({ words: [], count: 0 })
  })
})
