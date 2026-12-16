import { describe, expect, it, vi } from 'vitest'
import { Editor, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'

// The node view is a Vue component, which the test runner doesn't load.
vi.mock('./EditorMermaidBlock.vue', () => ({ default: {} }))

import { MermaidBlock } from './MermaidBlock'

const schema = getSchema([StarterKit, MermaidBlock])
const type = schema.nodes.mermaidBlock

// Enough of an element for the parse rules, which only read attributes.
const element = (attrs: Record<string, string>) =>
  ({ getAttribute: (name: string) => attrs[name] ?? null }) as unknown as HTMLElement

// A headless editor (no node views) holding `content`.
const editorWith = (content: object[]) =>
  new Editor({ extensions: [StarterKit, MermaidBlock], content: { type: 'doc', content } })

describe('mermaidBlock node', () => {
  it('is an atom block that starts with no source', () => {
    const node = type.create()
    expect(node.isAtom).toBe(true)
    expect(node.isBlock).toBe(true)
    expect(node.attrs).toEqual({ code: '' })
  })

  it('renders and parses back its own markup', () => {
    const spec = type.spec.toDOM!(type.create({ code: 'flowchart LR\n  a --> b' }))
    expect(spec).toEqual(['div', { 'data-code': 'flowchart LR\n  a --> b', 'data-type': 'mermaid-block' }])

    const rule = type.spec.parseDOM![0]
    expect(rule.tag).toBe('div[data-type="mermaid-block"]')
    expect(type.create(rule.getAttrs!(element({ 'data-code': 'graph TD' })) || null).attrs).toEqual({ code: 'graph TD' })
  })

  it('is its source as plain text', () => {
    const editor = editorWith([{ type: 'mermaidBlock', attrs: { code: 'graph TD' } }])
    expect(editor.getText()).toContain('graph TD')
    editor.destroy()
  })
})

describe('insertMermaidBlock', () => {
  // Left selected, the block would open its source field as soon as it's inserted.
  it('leaves the caret in a new line after the block, not on the block', () => {
    const editor = editorWith([{ type: 'paragraph' }])
    editor.commands.insertMermaidBlock({ code: 'graph TD', pos: 1 })

    const { doc, selection } = editor.state
    expect(doc.child(0).type.name).toBe('mermaidBlock')
    expect(doc.child(0).attrs.code).toBe('graph TD')
    expect(selection).toBeInstanceOf(TextSelection)
    expect(selection).not.toBeInstanceOf(NodeSelection)
    expect(selection.$from.parent.type.name).toBe('paragraph')
    expect(selection.$from.index(0)).toBe(1)
    editor.destroy()
  })

  it('moves into the text line that already follows', () => {
    const editor = editorWith([
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: 'Next' }] },
    ])
    editor.commands.insertMermaidBlock({ code: 'graph TD', pos: 1 })

    const { doc, selection } = editor.state
    expect(doc.childCount).toBe(2)
    expect(selection.$from.parent.textContent).toBe('Next')
    expect(selection.$from.parentOffset).toBe(0)
    editor.destroy()
  })
})
