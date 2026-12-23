import { describe, expect, it } from 'vitest'
import { createMeta, parseMeta, resolveContent, serializeMeta, WHITEBOARD_INITIAL_CONTENT } from './pageFile'

const isObject = (parsed: unknown) => !!parsed && typeof parsed === 'object'

describe('parseMeta', () => {
  it('reads a well-formed meta', () => {
    const raw = JSON.stringify({ version: 1, type: 'note', title: 'A', icon: '🦎' })
    expect(parseMeta(raw)).toEqual({ version: 1, type: 'note', title: 'A', icon: '🦎' })
  })

  it('round-trips what serializeMeta writes', () => {
    const meta = createMeta('whiteboard')
    expect(parseMeta(serializeMeta(meta))).toEqual(meta)
  })

  it('reads a banner', () => {
    const raw = JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: '00000000-0000-4000-8000-000000000001.webp', offsetY: 30 } })
    expect(parseMeta(raw)?.banner).toEqual({ file: '00000000-0000-4000-8000-000000000001.webp', offsetY: 30 })
  })

  it('round-trips a banner', () => {
    const meta = { ...createMeta('note'), banner: { file: '00000000-0000-4000-8000-000000000002.gif', offsetY: 50 } }
    expect(parseMeta(serializeMeta(meta))).toEqual(meta)
  })

  it('pulls a banner position back into 0–100', () => {
    const at = (offsetY: number) =>
      parseMeta(JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: '00000000-0000-4000-8000-000000000003.png', offsetY } }))?.banner?.offsetY
    expect(at(-20)).toBe(0)
    expect(at(140)).toBe(100)
  })

  it.each([
    ['invalid JSON', '{ nope'],
    ['a non-object', '42'],
    ['null', 'null'],
    ['no version', JSON.stringify({ type: 'note', title: 'A' })],
    ['a newer version', JSON.stringify({ version: 2, type: 'note', title: 'A' })],
    ['an unknown type', JSON.stringify({ version: 1, type: 'video', title: 'A' })],
    ['no type', JSON.stringify({ version: 1, title: 'A' })],
    ['no title', JSON.stringify({ version: 1, type: 'note' })],
    ['a non-string icon', JSON.stringify({ version: 1, type: 'note', title: 'A', icon: 3 })],
    ['a non-object banner', JSON.stringify({ version: 1, type: 'note', title: 'A', banner: 'banner.webp' })],
    ['a banner path', JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: '../x/banner.webp', offsetY: 50 } })],
    ['a banner naming another file', JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: 'content.json', offsetY: 50 } })],
    ['a banner not named as a media file', JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: 'banner.webp', offsetY: 50 } })],
    ['a banner with an uppercase name', JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: '00000000-0000-ABCD-8000-000000000001.webp', offsetY: 50 } })],
    ['a banner without a position', JSON.stringify({ version: 1, type: 'note', title: 'A', banner: { file: '00000000-0000-4000-8000-000000000001.webp' } })],
  ])('rejects %s', (_name, raw) => {
    expect(parseMeta(raw)).toBeNull()
  })
})

describe('resolveContent', () => {
  it('returns the original text of valid content', () => {
    expect(resolveContent('{"a":1}', isObject)).toEqual({ status: 'ok', content: '{"a":1}' })
  })

  it('reports unparseable content as corrupt', () => {
    expect(resolveContent('{"a":', isObject)).toEqual({ status: 'corrupt' })
  })

  it("reports content failing the editor's check as corrupt", () => {
    expect(resolveContent('{"a":1}', () => false)).toEqual({ status: 'corrupt' })
  })
})

describe('a new whiteboard', () => {
  it('shows its grid and snaps to it', () => {
    expect(JSON.parse(WHITEBOARD_INITIAL_CONTENT).settings).toEqual({ showGrid: true, snapToGrid: true })
  })
})
