import { describe, expect, it, vi } from 'vitest'

vi.mock('@/features/pages', () => ({
  WHITEBOARD_INITIAL_CONTENT: JSON.stringify({ version: 1, items: [] }),
}))

import { EMPTY_SCENE_JSON, isScene, parseScene, serializeScene } from './scene'

describe('isScene', () => {
  it('accepts the empty board and boards with items', () => {
    expect(isScene(JSON.parse(EMPTY_SCENE_JSON))).toBe(true)
    expect(isScene({ version: 1, items: [{ type: 'unknown-kind' }] })).toBe(true)
  })

  it('refuses a newer version', () => {
    expect(isScene({ version: 2, items: [] })).toBe(false)
  })

  it('refuses anything else', () => {
    for (const value of [null, undefined, 1, 'scene', [], {}, { version: 1 }, { items: [] }, { version: 1, items: {} }, { type: 'doc', content: [] }]) {
      expect(isScene(value)).toBe(false)
    }
  })
})

describe('parseScene', () => {
  it('gives the empty board its settings', () => {
    expect(parseScene(EMPTY_SCENE_JSON)).toEqual({ version: 1, settings: {}, items: [] })
  })

  it('keeps settings it finds', () => {
    expect(parseScene('{"version":1,"settings":{"showGrid":true},"items":[]}').settings).toEqual({ showGrid: true })
  })

  it('writes back everything it does not know about', () => {
    const file = {
      version: 1,
      // `background` is a setting older builds wrote; it's no longer read but kept.
      settings: { background: 'light', future: 1 },
      futureField: { a: 1 },
      items: [
        { id: 'a', type: 'rect', x: 0, y: 0, w: 1, h: 1, futureField: 'kept' },
        { type: 'kind-from-the-future', anything: [1, 2, 3] },
        null,
      ],
    }
    expect(JSON.parse(serializeScene(parseScene(JSON.stringify(file))))).toEqual(file)
  })
})
