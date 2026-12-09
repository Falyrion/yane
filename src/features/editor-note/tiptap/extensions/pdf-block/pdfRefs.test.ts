import { describe, expect, it, vi } from 'vitest'

vi.mock('@/features/media', () => ({
  isStoredPdfRef: (src: string) => src.length > 0 && !/^(https?:|data:|blob:)/i.test(src),
}))

import { collectPdfRefs } from './pdfRefs'

describe('collectPdfRefs', () => {
  it('finds PDF blocks at any depth', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'pdfBlock', attrs: { src: 'top.pdf', name: 'Top' } },
        { type: 'callout', content: [{ type: 'pdfBlock', attrs: { src: 'nested.pdf', name: 'Nested' } }] },
      ],
    }
    expect([...collectPdfRefs(doc)].sort()).toEqual(['nested.pdf', 'top.pdf'])
  })

  it('skips the dev-mode blob fallback, which owns no file', () => {
    const doc = { type: 'doc', content: [{ type: 'pdfBlock', attrs: { src: 'blob:abc', name: 'Dev' } }] }
    expect(collectPdfRefs(doc).size).toBe(0)
  })

  it('only counts PDF blocks', () => {
    const doc = { type: 'doc', content: [{ type: 'image', attrs: { src: 'a.pdf' } }, { type: 'pdfBlock', attrs: {} }] }
    expect(collectPdfRefs(doc).size).toBe(0)
  })
})
