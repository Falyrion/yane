import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import { BackgroundColor } from './BackgroundColor'

describe('BackgroundColor', () => {
  const schema = getSchema([StarterKit, TextStyle, Color, BackgroundColor])

  // The attributes of the span the mark renders.
  function rendered(attrs: Record<string, unknown>) {
    const mark = schema.marks.textStyle.create(attrs)
    return (mark.type.spec.toDOM!(mark, true) as unknown as [string, Record<string, string>])[1]
  }

  it('renders the marker class and its color, and keeps the plain background color', () => {
    const { class: className, style } = rendered({ backgroundColor: '#eab308' })
    expect(className).toBe('text-marker')
    expect(style).toContain('background-color: #eab308')
    expect(style).toContain('--_marker-color: #eab308')
  })

  it('keeps a text color set on the same text', () => {
    const { style } = rendered({ color: '#ef4444', backgroundColor: '#eab308' })
    expect(style).toMatch(/(^|; )color: #ef4444/)
    expect(style).toContain('--_marker-color: #eab308')
  })

  it('draws no marker without a background color', () => {
    expect(rendered({ color: '#ef4444' })).not.toHaveProperty('class')
    expect(rendered({ backgroundColor: '' })).not.toHaveProperty('class')
  })

  it('stores the color as before', () => {
    expect(schema.marks.textStyle.create({ backgroundColor: '#eab308' }).toJSON()).toEqual({
      type: 'textStyle',
      attrs: { color: null, backgroundColor: '#eab308' },
    })
  })
})
