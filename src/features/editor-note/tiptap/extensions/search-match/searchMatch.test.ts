import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Schema, type Node as PMNode } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { MemoryWorkspaceStore, setActiveWorkspaceStore } from '@/features/storage'
import { typedWords } from '@/shared/searchWords'
import { createSearchMatchPlugin, markMatch, searchMatchKey } from './SearchMatch'
import { findBoardMatch } from './findBoardMatch'
import { findMatch } from './findMatch'

// The nodes that matter here, by the names they have in a note.
const attr = (name: string) => ({ [name]: { default: null } })
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    blockquote: { group: 'block', content: 'block+' },
    mermaidBlock: { group: 'block', attrs: attr('code') },
    timelineBlock: { group: 'block', attrs: { ...attr('title'), ...attr('items') } },
    whiteboardBlock: { group: 'block', attrs: attr('src') },
    text: { group: 'inline' },
    emoji: { group: 'inline', inline: true },
    inlineMath: { group: 'inline', inline: true, attrs: attr('latex') },
  },
  marks: { bold: {} },
})

const p = (...content: (string | PMNode)[]) =>
  schema.node('paragraph', null, content.map((part) => (typeof part === 'string' ? schema.text(part) : part)))
const docOf = (...blocks: PMNode[]) => schema.node('doc', null, blocks)
const find = (doc: PMNode, typed: string) => findMatch(doc, typedWords(typed))
const marked = (doc: PMNode, typed: string) => find(doc, typed)?.ranges.map(({ from, to }) => doc.textBetween(from, to))

describe('findMatch', () => {
  it('finds the first block with the most of the words', () => {
    const doc = docOf(p('A budget'), schema.node('blockquote', null, [p('Müller and the budget')]), p('budget muller'))
    expect(find(doc, 'budg mull')).toMatchObject({ count: 2, inText: true })
    expect(marked(doc, 'budg mull')).toEqual(['Müller', 'budget'])
    expect(marked(doc, 'budget zebra')).toEqual(['budget'])
    expect(find(doc, 'budget')!.ranges).toHaveLength(1)
  })

  it('finds words after an emoji and across formatting', () => {
    const doc = docOf(p('Go ', schema.node('emoji'), ' to the no', schema.text('te', [schema.mark('bold')]), 'book now'))
    expect(marked(doc, 'notebook')).toEqual(['notebook'])
  })

  it('finds equations and blocks that keep their text in attributes', () => {
    const doc = docOf(
      p('Sum: ', schema.node('inlineMath', { latex: '\\alpha + 1' })),
      schema.node('mermaidBlock', { code: 'graph TD; Start --> Finish' }),
      schema.node('timelineBlock', { title: 'Plan', items: [{ title: 'Launch' }] }),
    )
    expect(find(doc, 'alpha')).toEqual({ count: 1, ranges: [{ from: 6, to: 7, node: true }], inText: true })
    expect(find(doc, 'finish')).toEqual({ count: 1, ranges: [{ from: 8, to: 9, node: true }], inText: false })
    expect(find(doc, 'launch plan')).toMatchObject({ count: 2, ranges: [{ from: 9, to: 10, node: true }] })
  })

  it('finds nothing in the middle of a word, or when nothing was typed', () => {
    const doc = docOf(p('notebook'))
    expect(find(doc, 'book')).toBeNull()
    expect(find(doc, '++')).toBeNull()
  })
})

describe('findBoardMatch', () => {
  let db: MemoryWorkspaceStore

  beforeEach(async () => {
    db = new MemoryWorkspaceStore()
    setActiveWorkspaceStore(db)
    const scene = (...texts: string[]) => JSON.stringify({ shapes: [{ type: 'pen' }, ...texts.map((text) => ({ type: 'text', text }))] })
    await db.createPage({
      uuid: 'note', type: 'note', title: 'Note', parentUuid: null, sortKey: 'a', content: '{}', contentVersion: 1, links: [],
      boards: [
        { uuid: 'one', scene: scene('budget'), contentVersion: 1 },
        { uuid: 'both', scene: scene('budget', 'zebra'), contentVersion: 1 },
        { uuid: 'broken', scene: '{', contentVersion: 1 },
      ],
    })
  })
  afterEach(() => {
    setActiveWorkspaceStore(null)
    vi.restoreAllMocks()
  })

  const board = (src: string | null) => schema.node('whiteboardBlock', { src })

  it('finds the board with the most of the words, and skips missing and broken ones', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const doc = docOf(board(null), board('gone'), board('broken'), board('one'), board('both'))
    expect(await findBoardMatch(doc, typedWords('budg zebra'))).toEqual({ src: 'both', count: 2 })
    expect(await findBoardMatch(doc, typedWords('budget'))).toEqual({ src: 'one', count: 1 })
    expect(await findBoardMatch(doc, typedWords('other'))).toBeNull()
    expect(logged).toHaveBeenCalled()
  })
})

describe('the marks', () => {
  const marks = (state: EditorState) => searchMatchKey.getState(state)!.find().map(({ from, to }) => [from, to])

  function found() {
    const doc = docOf(p('first'), p('the budget'))
    const state = EditorState.create({ doc, plugins: [createSearchMatchPlugin()] })
    return state.apply(markMatch(state, find(doc, 'budget')!))
  }

  it('mark the words and put the caret there', () => {
    const state = found()
    expect(marks(state)).toEqual([[12, 18]])
    expect(state.selection.from).toBe(12)
  })

  it('go with the next click or edit', () => {
    const state = found()
    expect(marks(state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1))))).toEqual([])
    expect(marks(state.apply(state.tr.insertText('x', 1)))).toEqual([])
  })

  it("stay through the editor's own changes", () => {
    const state = found()
    expect(marks(state.apply(state.tr.insertText('x', 1).setMeta('addToHistory', false)))).toEqual([[13, 19]])
    expect(marks(state.apply(state.tr.setMeta('other', true)))).toEqual([[12, 18]])
  })
})
