// ------------------------------------------------------------------------------
// What can be done with a whole block: used by the drag handle's menu, for the block the
// handle points at, and by the block bar of touch screens, for the block the caret is in.
// ------------------------------------------------------------------------------

import type { Editor } from '@tiptap/core'
import { Fragment, type Node } from '@tiptap/pm/model'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { currentPageUuid } from '../page-context/PageContext'
import { withCopiedBoards } from '../whiteboard-block/whiteboardBlockStore'

export interface Block {
  pos: number
  node: Node
}

interface PathBlock extends Block {
  parent: Node
  index: number // in the parent
}

const ITEM_TYPES = ['listItem', 'taskItem']

// ------------------------------------------------------------------------------
// The block the caret is in
// ------------------------------------------------------------------------------

// The blocks around the selection's start, outermost first. The last one is what someone
// would call "this block": a list's item rather than the paragraph in it, a table rather
// than the cell, and a list or callout rather than the only thing in it. A column isn't a
// block to act on, so it's never in the path; the layout it is in is.
function blockPath({ selection }: EditorState): PathBlock[] {
  const { $from } = selection
  const path: PathBlock[] = []
  for (let depth = 1; depth <= $from.depth; depth++) {
    path.push({ pos: $from.before(depth), node: $from.node(depth), parent: $from.node(depth - 1), index: $from.index(depth - 1) })
  }
  if (selection instanceof NodeSelection && selection.node.isBlock) {
    path.push({ pos: selection.from, node: selection.node, parent: $from.parent, index: $from.index() })
  }

  const column = path.findIndex(({ node }) => node.type.name === 'column')
  if (column !== -1) path.splice(column, 1)

  const table = path.findIndex(({ node }) => node.type.name === 'table')
  if (table !== -1) path.length = table + 1

  while (path.length > 1) {
    const { parent, index } = path[path.length - 1]
    if (parent.type.name === 'column') break
    const standsForParent = parent.childCount === 1 || (index === 0 && ITEM_TYPES.includes(parent.type.name))
    if (!standsForParent) break
    path.pop()
  }
  return path
}

export function blockAtCaret(state: EditorState): Block | null {
  return blockPath(state).at(-1) ?? null
}

// ------------------------------------------------------------------------------
// Moving
// ------------------------------------------------------------------------------

// Swaps the caret's block with the one above (-1) or below (1) it. At the edge of what it
// is in, that moves instead: the first item of a list takes the whole list up. Returns
// whether anything can move, and without `dispatch` does only that.
export function moveBlock(state: EditorState, direction: -1 | 1, dispatch?: (tr: Transaction) => void): boolean {
  for (const { pos, node, parent, index } of blockPath(state).reverse()) {
    const other = index + direction
    if (other < 0 || other >= parent.childCount) continue

    const sibling = parent.child(other)
    const children = [...parent.children]
    children[index] = sibling
    children[other] = node
    // An item has to start with its paragraph, for one.
    if (!parent.type.validContent(Fragment.from(children))) continue

    if (dispatch) {
      // It is the other block that is moved, so the caret and the keyboard stay put.
      const from = direction === -1 ? pos - sibling.nodeSize : pos + node.nodeSize
      const tr = state.tr.delete(from, from + sibling.nodeSize)
      tr.insert(direction === -1 ? from + node.nodeSize : pos, sibling)
      dispatch(tr.scrollIntoView())
    }
    return true
  }
  return false
}

// ------------------------------------------------------------------------------
// Adding, copying and deleting
// ------------------------------------------------------------------------------

// The last block of a column takes the column with it.
export function deleteBlock(editor: Editor, { pos, node }: Block) {
  const $pos = editor.state.doc.resolve(pos)
  const emptiesColumn = $pos.parent.type.name === 'column' && $pos.parent.childCount === 1
  const range = emptiesColumn ? { from: $pos.before(), to: $pos.after() } : { from: pos, to: pos + node.nodeSize }
  editor.chain().focus().deleteRange(range).run()
}

// Insert a copy of the block right below it. "The block" is whatever Delete would
// remove: a paragraph, a whole list (from its first item), a single list item, etc.
// Whiteboards in it get their own copy of the board under a new id (see
// withCopiedBoards), since two blocks sharing one board would overwrite each other.
// That copy is async, so the original is checked to still be in place before the
// insert; if the note changed in the meantime, nothing is inserted.
export async function duplicateBlock(editor: Editor, { pos, node }: Block) {
  const pageUuid = currentPageUuid(editor)
  if (!pageUuid) return

  let copy
  try {
    copy = await withCopiedBoards(node.toJSON(), pageUuid)
  } catch (err) {
    console.error('[blocks] failed to duplicate a whiteboard:', err)
    return
  }
  if (editor.isDestroyed || editor.state.doc.nodeAt(pos) !== node) return

  editor.chain().focus().insertContentAt(pos + node.nodeSize, copy).run()
}

// Opens the slash menu for a new block below this one.
export function insertBelow(editor: Editor, { pos, node }: Block) {
  // Inserting "/" programmatically triggers the slash suggestion, exactly as
  // typing it would. Reuse the current line if it's already an empty text
  // block, otherwise add a fresh paragraph right below.
  if (node.isTextblock && node.content.size === 0) {
    editor.chain().focus().setTextSelection(pos + 1).insertContent('/').scrollIntoView().run()
    return
  }
  const insertAt = pos + node.nodeSize
  editor
    .chain()
    .focus()
    .insertContentAt(insertAt, { type: 'paragraph' })
    .setTextSelection(insertAt + 1)
    .insertContent('/')
    .scrollIntoView()
    .run()
}
