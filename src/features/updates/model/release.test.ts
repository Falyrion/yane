import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkLatestRelease, isNewer, parseVersion } from './release'

describe('parseVersion', () => {
  it('reads a version with or without a leading v', () => {
    expect(parseVersion('26.12.1')).toEqual([26, 12, 1])
    expect(parseVersion('v26.12.1')).toEqual([26, 12, 1])
  })

  it('refuses anything else', () => {
    for (const text of ['', 'latest', '26.12', '26.12.1-beta.1', 'yane-26.12.1']) {
      expect(parseVersion(text)).toBeNull()
    }
  })
})

describe('isNewer', () => {
  it('compares the parts as numbers', () => {
    expect(isNewer([26, 12, 0], [26, 9, 0])).toBe(true)
    expect(isNewer([26, 9, 0], [26, 12, 0])).toBe(false)
    expect(isNewer([27, 1, 0], [26, 12, 5])).toBe(true)
    expect(isNewer([26, 12, 1], [26, 12, 0])).toBe(true)
  })

  it('is false for the same version', () => {
    expect(isNewer([26, 12, 0], [26, 12, 0])).toBe(false)
  })
})

describe('checkLatestRelease', () => {
  afterEach(() => vi.unstubAllGlobals())

  const answer = (body: string, status = 200) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))

  it('finds a newer release', async () => {
    answer('{"tag_name": "v26.12.1"}')
    expect(await checkLatestRelease('26.12.0')).toEqual({ kind: 'available', version: '26.12.1' })
  })

  it('reports the same or an older release as current', async () => {
    answer('{"tag_name": "v26.12.0"}')
    expect(await checkLatestRelease('26.12.0')).toEqual({ kind: 'current' })
    answer('{"tag_name": "v26.11.3"}')
    expect(await checkLatestRelease('26.12.0')).toEqual({ kind: 'current' })
  })

  it('fails when there is no release or the repository is private', async () => {
    answer('{"message": "Not Found"}', 404)
    expect(await checkLatestRelease('26.12.0')).toEqual({ kind: 'failed' })
  })

  it('fails when GitHub cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await checkLatestRelease('26.12.0')).toEqual({ kind: 'failed' })
  })

  it('fails on an answer it cannot read', async () => {
    for (const body of ['<html></html>', 'null', '{}', '{"tag_name": "nightly"}']) {
      answer(body)
      expect(await checkLatestRelease('26.12.0')).toEqual({ kind: 'failed' })
    }
  })
})
