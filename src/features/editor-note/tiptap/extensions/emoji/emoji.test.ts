import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Emoji } from './Emoji'

// The suggestion menu is a Vue component, which the test runner doesn't load.
vi.mock('./suggestion', () => ({ suggestion: {} }))

const schema = getSchema([StarterKit, Emoji])

const heading = (...content: ReturnType<typeof schema.text>[]) =>
  schema.nodes.heading.create({ level: 2 }, content)
const emoji = (name: string) => schema.nodes.emoji.create({ name })

describe('Emoji textContent', () => {
  it('includes the emoji character in the text', () => {
    expect(heading(emoji('rocket'), schema.text(' Launch')).textContent).toBe('🚀 Launch')
  })

  it('gives a heading of only an emoji some text', () => {
    expect(heading(emoji('rocket')).textContent).toBe('🚀')
  })

  it('falls back to the shortcode for an unknown name', () => {
    expect(heading(emoji('no_such_emoji')).textContent).toBe(':no_such_emoji:')
  })
})
