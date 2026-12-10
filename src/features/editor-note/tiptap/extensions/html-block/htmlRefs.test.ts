import { describe, expect, it, vi } from 'vitest'

vi.mock('@/features/media', () => ({
  isStoredHtmlRef: (src: unknown) => typeof src === 'string' && src.length > 0 && !/^(https?:|data:|blob:)/i.test(src),
}))

import { collectHtmlRefs } from './htmlRefs'

describe('collectHtmlRefs', () => {
  it('finds HTML blocks at any depth', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'htmlBlock', attrs: { src: 'top.html', height: 400 } },
        { type: 'callout', content: [{ type: 'htmlBlock', attrs: { src: 'nested.html', height: 200 } }] },
      ],
    }
    expect([...collectHtmlRefs(doc)].sort()).toEqual(['nested.html', 'top.html'])
  })

  it('skips blocks without a file and the dev-mode blob fallback', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'htmlBlock', attrs: { src: null, height: 400 } },
        { type: 'htmlBlock', attrs: { height: 400 } },
        { type: 'htmlBlock', attrs: { src: 'blob:abc', height: 400 } },
      ],
    }
    expect(collectHtmlRefs(doc).size).toBe(0)
  })

  it('only counts HTML blocks', () => {
    const doc = { type: 'doc', content: [{ type: 'pdfBlock', attrs: { src: 'a.html' } }, { type: 'image', attrs: { src: 'b.html' } }] }
    expect(collectHtmlRefs(doc).size).toBe(0)
  })
})
