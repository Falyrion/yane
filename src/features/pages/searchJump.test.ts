import { beforeEach, describe, expect, it } from 'vitest'
import { clearSearchJump, pendingSearchJump, setSearchJump, takeSearchJump } from './searchJump'

beforeEach(clearSearchJump)

describe('searchJump', () => {
  it('is taken once, by the page it is for', () => {
    setSearchJump('a', 'budget')
    expect(takeSearchJump('b')).toBeNull()
    expect(pendingSearchJump.value).toEqual({ uuid: 'a', typed: 'budget' })
    expect(takeSearchJump('a')).toBe('budget')
    expect(takeSearchJump('a')).toBeNull()
  })

  it('can be forgotten', () => {
    setSearchJump('a', 'budget')
    clearSearchJump()
    expect(takeSearchJump('a')).toBeNull()
  })
})
