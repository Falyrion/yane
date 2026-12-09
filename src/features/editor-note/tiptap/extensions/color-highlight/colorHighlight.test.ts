import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { findColorCodes } from './colorMatches'
import { colorHighlightKey, createColorHighlightPlugin } from './ColorHighlight'

describe('findColorCodes', () => {
  const colors = (text: string) => findColorCodes(text).map((m) => m.color)

  it('finds 3, 4, 6 and 8 character codes in any case', () => {
    expect(colors('#fff #0D0D0D #A975FFcc #abcd')).toEqual(['#fff', '#0D0D0D', '#A975FFcc', '#abcd'])
  })

  it('finds words made of a–f too', () => {
    expect(colors('#add #bad #cafe #decade')).toEqual(['#add', '#bad', '#cafe', '#decade'])
  })

  it('skips 5, 7 and longer runs, and codes running into a word', () => {
    expect(colors('#12345 #1234567 #123456789 #fffx #ab')).toEqual([])
  })

  it('reports offsets in the text', () => {
    expect(findColorCodes('a #fff b')).toEqual([{ from: 2, to: 6, color: '#fff' }])
  })
})

describe('ColorHighlight plugin', () => {
  const schema = getSchema([StarterKit])

  function stateFor(texts: string[]) {
    const doc = schema.node('doc', null, texts.map((text) =>
      schema.node('paragraph', null, text ? [schema.text(text)] : [])))
    return EditorState.create({ doc, plugins: [createColorHighlightPlugin()] })
  }

  // The swatches as [from, to] pairs, sorted, for comparing two sets.
  function swatches(state: EditorState) {
    return colorHighlightKey.getState(state)!.find()
      .map((d) => [d.from, d.to])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
  }

  function rescanned(doc: PMNode) {
    return swatches(EditorState.create({ doc, plugins: [createColorHighlightPlugin()] }))
  }

  it('marks every code when the note opens', () => {
    const state = stateFor(['one #fff two', 'none', '#A975FF and #cafe'])
    expect(swatches(state)).toEqual([[5, 9], [21, 28], [33, 38]])
  })

  it('updates a code as it is typed and broken', () => {
    let state = stateFor(['color #ab'])
    expect(swatches(state)).toEqual([])
    state = state.apply(state.tr.insertText('c', 10))
    expect(swatches(state)).toEqual([[7, 11]])
    state = state.apply(state.tr.insertText('x', 11))
    expect(swatches(state)).toEqual([])
  })

  it('keeps swatches in other blocks when one block is edited', () => {
    let state = stateFor(['#fff', 'text', '#000'])
    const before = colorHighlightKey.getState(state)!.find(13, 19)
    state = state.apply(state.tr.insertText('more ', 7))
    expect(swatches(state)).toEqual(rescanned(state.doc))
    // The last block's swatch is the same decoration, moved along.
    expect(colorHighlightKey.getState(state)!.find(18, 24)[0].spec).toBe(before[0].spec)
  })

  it('handles splitting and joining blocks', () => {
    let state = stateFor(['before #abc after', '#123456'])
    // Split the first paragraph inside its code: "#a" | "bc after".
    state = state.apply(state.tr.split(10))
    expect(swatches(state)).toEqual(rescanned(state.doc))
    // Join them again: the code is whole once more.
    state = state.apply(state.tr.join(11))
    expect(swatches(state)).toEqual(rescanned(state.doc))
    expect(swatches(state).length).toBe(2)
  })

  it('matches a full rescan after many random edits', () => {
    const pieces = ['#', 'a', 'f', '0', '9', ' ', 'x', '#fff', '#A975FF', ' text ']
    let seed = 7
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }

    let state = stateFor(['start #fff', '', 'middle #123 and #abcdef', 'end'])
    for (let i = 0; i < 400; i++) {
      const size = state.doc.content.size
      const pos = 1 + random(size - 1)
      const $pos = state.doc.resolve(pos)
      const tr = state.tr
      const action = random(10)
      if (!$pos.parent.isTextblock) continue
      if (action < 6) {
        tr.insertText(pieces[random(pieces.length)], pos)
      } else if (action < 8) {
        const end = Math.min($pos.end(), pos + 1 + random(4))
        if (end > pos) tr.delete(pos, end)
      } else if (action < 9) {
        tr.split(pos)
      } else {
        // Join with the next block, when there is one.
        const after = $pos.after()
        if (after < size && state.doc.resolve(after).nodeAfter?.isTextblock) tr.join(after)
      }
      tr.setSelection(TextSelection.create(tr.doc, 1))
      state = state.apply(tr)
      expect(swatches(state)).toEqual(rescanned(state.doc))
    }
  })
})
