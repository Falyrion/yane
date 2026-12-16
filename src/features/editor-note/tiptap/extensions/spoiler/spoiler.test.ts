import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { Spoiler, createSpoilerRevealPlugin, selectedSpoilers, spoilerRevealKey } from './Spoiler'

describe('Spoiler', () => {
  const schema = getSchema([StarterKit, Spoiler])
  const spoiler = schema.marks.spoiler
  const bold = schema.marks.bold

  // "ab" + spoiler("cd" + bold("ef")) + "gh" + spoiler("ij"): the first spoiler runs
  // from 3 to 7 across two text nodes, the second from 9 to 11.
  function stateFor() {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('ab'),
        schema.text('cd', [spoiler.create()]),
        schema.text('ef', [spoiler.create(), bold.create()]),
        schema.text('gh'),
        schema.text('ij', [spoiler.create()]),
      ]),
    ])
    return EditorState.create({ doc, plugins: [createSpoilerRevealPlugin(spoiler)] })
  }

  function select(state: EditorState, from: number, to = from) {
    return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)))
  }

  const ranges = (state: EditorState) => selectedSpoilers(state, spoiler).map((r) => [r.from, r.to])
  const clicked = (state: EditorState) => spoilerRevealKey.getState(state)!.find().map((d) => [d.from, d.to])

  it('wraps every other mark, so one span covers the whole run', () => {
    expect(Object.keys(schema.marks)[0]).toBe('spoiler')
  })

  it('finds the whole spoiler the caret is in or next to', () => {
    expect(ranges(select(stateFor(), 4))).toEqual([[3, 7]])
    expect(ranges(select(stateFor(), 6))).toEqual([[3, 7]])
    expect(ranges(select(stateFor(), 7))).toEqual([[3, 7]])
    expect(ranges(select(stateFor(), 8))).toEqual([])
  })

  it('finds every spoiler a selection touches', () => {
    expect(ranges(select(stateFor(), 2, 10))).toEqual([[3, 7], [9, 11]])
    expect(ranges(select(stateFor(), 1, 2))).toEqual([])
  })

  it('keeps a clicked spoiler revealed through edits, once', () => {
    let state = stateFor()
    state = state.apply(state.tr.setMeta(spoilerRevealKey, { from: 9, to: 11 }))
    state = state.apply(state.tr.setMeta(spoilerRevealKey, { from: 9, to: 11 }))
    expect(clicked(state)).toEqual([[9, 11]])
    state = state.apply(state.tr.insertText('xx', 1))
    expect(clicked(state)).toEqual([[11, 13]])
  })

  it('shows the selected spoilers besides the clicked ones', () => {
    let state = stateFor()
    state = state.apply(state.tr.setMeta(spoilerRevealKey, { from: 9, to: 11 }))
    state = select(state, 4)
    const plugin = state.plugins.find((p) => p.spec.key === spoilerRevealKey)!
    const decorations = plugin.props.decorations!.call(plugin, state) as ReturnType<typeof spoilerRevealKey.getState>
    expect(decorations!.find().map((d) => [d.from, d.to]).sort((a, b) => a[0] - b[0])).toEqual([[3, 7], [9, 11]])
    expect(clicked(state)).toEqual([[9, 11]])
  })
})
