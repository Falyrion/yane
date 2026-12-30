import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { EditorState, type Plugin } from '@tiptap/pm/state'
import type { DecorationSet } from '@tiptap/pm/view'

import { lowlight } from './lowlight'

const extension = CodeBlockLowlight.configure({ lowlight })
const schema = getSchema([StarterKit.configure({ codeBlock: false }), extension])

// The real highlighting plugin, taken from the extension without an editor.
const addPlugins = extension.config.addProseMirrorPlugins as unknown as (this: object) => Plugin[]
const plugin = addPlugins.call({ name: extension.name, options: extension.options, parent: () => [] })[0]!

// How many highlighted pieces the editor shows for this code.
function highlightCount(language: string | null, code: string): number {
  const block = schema.node('codeBlock', { language }, [schema.text(code)])
  const state = EditorState.create({ doc: schema.node('doc', null, [block]), plugins: [plugin] })
  return (plugin.getState(state) as DecorationSet).find().length
}

const CODE = 'const answer = 42 // return "text"'

describe('code block highlighting', () => {
  it('highlights a known language and its aliases', () => {
    expect(highlightCount('javascript', CODE)).toBeGreaterThan(0)
    expect(highlightCount('js', CODE)).toBeGreaterThan(0)
  })

  it('leaves plain text without highlighting', () => {
    expect(highlightCount(null, CODE)).toBe(0)
  })

  it('leaves an unknown language without highlighting', () => {
    expect(highlightCount('text', CODE)).toBe(0)
    expect(highlightCount('brainfuck', CODE)).toBe(0)
  })
})
