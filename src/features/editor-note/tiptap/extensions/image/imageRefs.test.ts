import { describe, expect, it, vi } from 'vitest'

vi.mock('@/features/media', () => ({
  isStoredImageRef: (src: string) => src.length > 0 && !/^(https?:|data:|blob:)/i.test(src),
}))

import { collectImageRefs } from './imageRefs'

describe('collectImageRefs', () => {
  it('finds images at any depth', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { src: 'top.webp' } },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'image', attrs: { src: 'nested.png' } }] }] },
      ],
    }
    expect([...collectImageRefs(doc)].sort()).toEqual(['nested.png', 'top.webp'])
  })

  it('skips external images, which own no file', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { src: 'https://example.com/a.png' } },
        { type: 'image', attrs: { src: 'data:image/png;base64,AAAA' } },
        { type: 'image', attrs: { src: 'blob:abc' } },
      ],
    }
    expect(collectImageRefs(doc).size).toBe(0)
  })

  it('only counts image nodes', () => {
    const doc = { type: 'doc', content: [{ type: 'whiteboardBlock', attrs: { src: 'board-id' } }, { type: 'image', attrs: {} }] }
    expect(collectImageRefs(doc).size).toBe(0)
  })
})
