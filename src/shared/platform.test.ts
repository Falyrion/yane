import { afterEach, describe, expect, it, vi } from 'vitest'
import { isMacOS } from './platform'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

describe('isMacOS', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['a Mac', MAC, true],
    ['an iPhone, which calls itself "like Mac OS X"', IPHONE, false],
    ['Windows', WINDOWS, false],
  ])('on %s', (_, userAgent, expected) => {
    vi.stubGlobal('navigator', { userAgent })
    expect(isMacOS()).toBe(expected)
  })
})
