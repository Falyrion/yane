// -----------------------------------------------------------------------
// Lists that join the list below
//
// Typing a list marker ("- ", "* ", "1. ", "[ ] ") turns the line into a list.
// Tiptap's rule already joins that new list with a list of the same type right
// above it, but not with one right below: a bullet typed just above a bullet list
// stayed a separate one-item list. These versions of BulletList, OrderedList and
// TaskItem (which owns the "[ ] " rule; it makes a task list) also join the new
// list with the list right below when it has the same type, so the new line
// becomes the combined list's first item. A different type below (a bullet above
// a numbered list, say) stays separate.
//
// Only the list's own input rule does this: each of Tiptap's rules is wrapped, and
// after it has made the list the join is added to the same transaction, so one undo
// takes the whole thing back. A joined numbered list keeps the new list's start
// number, so typing "1. " above a list numbered from 1 continues it from 1.
// Toggling a list from the menus already joins both ways (Tiptap's toggleList).
// -----------------------------------------------------------------------

import { InputRule } from '@tiptap/core'
import type { NodeType } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { canJoin } from '@tiptap/pm/transform'
import { BulletList as BaseBulletList, OrderedList as BaseOrderedList, TaskItem as BaseTaskItem } from '@tiptap/extension-list'

// Joins the list of `type` holding the selection (the one an input rule just
// made: the innermost list of that type around the caret) with the next block, if
// that's a list of the same type.
export function joinListBelow(tr: Transaction, type: NodeType): void {
  const { $from } = tr.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type !== type) continue
    const after = $from.after(depth)
    const next = tr.doc.resolve(after).nodeAfter
    if (next?.type === type && canJoin(tr.doc, after)) tr.join(after)
    return
  }
}

// The same rules, each also joining the list it made with a matching list below.
// A rule that declines (returns null) is left as it is.
export function joiningListBelow(rules: InputRule[], type: NodeType): InputRule[] {
  return rules.map((rule) => new InputRule({
    find: rule.find,
    undoable: rule.undoable,
    handler: (props) => {
      const result = rule.handler(props)
      if (result === null) return null
      joinListBelow(props.state.tr, type)
      return result
    },
  }))
}

export const BulletList = BaseBulletList.extend({
  addInputRules() {
    return joiningListBelow(this.parent?.() ?? [], this.type)
  },
})

export const OrderedList = BaseOrderedList.extend({
  addInputRules() {
    return joiningListBelow(this.parent?.() ?? [], this.type)
  },
})

// The task rule belongs to the item: it wraps the line in a task list, which is the
// list to join.
export const TaskItem = BaseTaskItem.extend({
  addInputRules() {
    return joiningListBelow(this.parent?.() ?? [], this.editor.schema.nodes.taskList)
  },

  // Nothing to do with joining: gives Tiptap's checkbox the look of the app's own (see
  // shared/ui/checkbox/checkbox.css).
  addNodeView() {
    const createView = this.parent?.()
    if (!createView) return null
    return (props) => {
      const view = createView(props)
      if (view.dom instanceof HTMLElement) {
        view.dom.querySelector('input[type="checkbox"]')?.classList.add('checkbox')
      }
      return view
    }
  },
})
