import { describe, expect, it } from 'vitest'
import { InputRule, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { findWrapping } from '@tiptap/pm/transform'
import type { NodeType } from '@tiptap/pm/model'
import { joinListBelow, joiningListBelow } from './ListJoin'

const schema = getSchema([StarterKit, TaskList, TaskItem])
const { doc, paragraph, bulletList, orderedList, listItem, taskList, taskItem } = schema.nodes

const p = (text: string) => paragraph.create(null, text ? schema.text(text) : null)
const bullets = (...texts: string[]) => bulletList.create(null, texts.map((t) => listItem.create(null, p(t))))
const numbers = (...texts: string[]) => orderedList.create(null, texts.map((t) => listItem.create(null, p(t))))
const tasks = (...texts: string[]) => taskList.create(null, texts.map((t) => taskItem.create(null, p(t))))

// What an input rule does after the marker was typed: wrap the caret's paragraph
// (the first block) in a list of `type`. The caret sits in that paragraph.
function typeListMarker(blocks: ReturnType<typeof p>[], type: NodeType) {
  const state = EditorState.create({ doc: doc.create(null, blocks) })
  const tr = state.tr.setSelection(TextSelection.create(state.doc, 1))
  const range = tr.doc.resolve(1).blockRange()!
  tr.wrap(range, findWrapping(range, type)!)
  return tr
}

// A compact shape of the document: block types with their items' texts.
function shape(node: ReturnType<typeof p>) {
  const out: (string | string[])[] = []
  node.forEach((block) => {
    if (block.type === paragraph) out.push(`p:${block.textContent}`)
    else {
      const items: string[] = []
      block.forEach((item) => items.push(item.textContent))
      out.push([block.type.name, ...items])
    }
  })
  return out
}

describe('joinListBelow', () => {
  it('joins a new bullet list with a bullet list below, new item first', () => {
    const tr = typeListMarker([p('new'), bullets('one', 'two')], bulletList)
    joinListBelow(tr, bulletList)
    expect(shape(tr.doc)).toEqual([['bulletList', 'new', 'one', 'two']])
  })

  it('joins numbered lists', () => {
    const tr = typeListMarker([p('new'), numbers('one')], orderedList)
    joinListBelow(tr, orderedList)
    expect(shape(tr.doc)).toEqual([['orderedList', 'new', 'one']])
  })

  it('joins task lists', () => {
    const tr = typeListMarker([p('new'), tasks('one')], taskList)
    joinListBelow(tr, taskList)
    expect(shape(tr.doc)).toEqual([['taskList', 'new', 'one']])
  })

  it('leaves a list of another type below alone', () => {
    const tr = typeListMarker([p('new'), bullets('one')], orderedList)
    joinListBelow(tr, orderedList)
    expect(shape(tr.doc)).toEqual([['orderedList', 'new'], ['bulletList', 'one']])
  })

  it('leaves a list further down alone', () => {
    const tr = typeListMarker([p('new'), p('between'), bullets('one')], bulletList)
    joinListBelow(tr, bulletList)
    expect(shape(tr.doc)).toEqual([['bulletList', 'new'], 'p:between', ['bulletList', 'one']])
  })

  it('keeps the caret in the new first item', () => {
    const tr = typeListMarker([p('new'), bullets('one')], bulletList)
    joinListBelow(tr, bulletList)
    expect(tr.selection.$from.parent.textContent).toBe('new')
  })
})

describe('joiningListBelow', () => {
  // A stand-in for Tiptap's rule: wraps the caret's paragraph in a bullet list,
  // or declines when told to.
  function fakeRule(decline = false) {
    return new InputRule({
      find: /^-\s$/,
      handler: ({ state }) => {
        if (decline) return null
        const range = state.tr.doc.resolve(state.tr.selection.from).blockRange()!
        state.tr.wrap(range, findWrapping(range, bulletList)!)
      },
    })
  }

  function run(rule: InputRule, blocks: ReturnType<typeof p>[]) {
    const state = EditorState.create({ doc: doc.create(null, blocks) })
    const tr = state.tr.setSelection(TextSelection.create(state.doc, 1))
    const props = { state: { tr }, range: { from: 1, to: 1 } } as unknown as Parameters<InputRule['handler']>[0]
    return { result: rule.handler(props), tr }
  }

  it('runs the rule, then joins with the list below', () => {
    const [rule] = joiningListBelow([fakeRule()], bulletList)
    const { tr } = run(rule, [p('new'), bullets('one')])
    expect(shape(tr.doc)).toEqual([['bulletList', 'new', 'one']])
  })

  it('keeps the rule\'s pattern and undo setting', () => {
    const original = fakeRule()
    const [rule] = joiningListBelow([original], bulletList)
    expect(rule.find).toBe(original.find)
    expect(rule.undoable).toBe(original.undoable)
  })

  it('passes on a rule that declines, without joining', () => {
    const [rule] = joiningListBelow([fakeRule(true)], bulletList)
    const { result, tr } = run(rule, [p('new'), bullets('one')])
    expect(result).toBeNull()
    expect(tr.steps.length).toBe(0)
  })
})
