import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'

// The node view and the emoji menu are Vue components, which the test runner
// doesn't load; the page index is a stand-in with one live page.
vi.mock('./EditorPageReference.vue', () => ({ default: {} }))
vi.mock('../emoji/suggestion', () => ({ suggestion: {} }))
vi.mock('@/features/pages', () => ({
  useFilesStore: () => ({ findPage: (uuid: string) => (uuid === 'live' ? { uuid, title: 'Other page' } : null) }),
}))
vi.mock('@/shared/i18n', () => ({
  i18n: { global: { t: (key: string) => (key === 'editorNote.pageDeleted' ? 'Page deleted' : key) } },
}))

import { Emoji } from '../emoji/Emoji'
import { PageReference } from './PageReference'

// The same order as the editor: Emoji is registered before PageReference.
const schema = getSchema([StarterKit, Emoji, PageReference])

const heading = (...content: PMNode[]) => schema.nodes.heading.create({ level: 2 }, content)
const ref = (pageId: string) => schema.nodes.pageReference.create({ pageId })

describe('PageReference textContent', () => {
  it('includes the referenced page title in the text', () => {
    expect(heading(schema.text('See '), ref('live')).textContent).toBe('See Other page')
  })

  it('reads as "Page deleted" when the page is gone', () => {
    expect(heading(ref('gone')).textContent).toBe('Page deleted')
  })

  // Tiptap applies every extension's extendNodeSchema to every node; the
  // reference's leafText must stay on the reference.
  it('leaves the text of emojis and other leaves alone', () => {
    expect(heading(schema.nodes.emoji.create({ name: 'rocket' }), schema.text(' Launch')).textContent).toBe('🚀 Launch')
    expect(heading(schema.text('a'), schema.nodes.hardBreak.create(), schema.text('b')).textContent).not.toContain('Page deleted')
  })
})
