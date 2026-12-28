// -----------------------------------------------------------------------
// Dropping a block beside another, which puts the two in columns (see SideDrop for the
// pointer's part of it, and Columns for the nodes).
// -----------------------------------------------------------------------

import { Fragment, type Node } from '@tiptap/pm/model'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'

import { isEmptyLine, MAX_COLUMNS } from './Columns'

// Beside what a block is dropped: something directly in the note, and which column the
// block becomes there. For a column list that is an index among its columns, for any
// other block 0 (left of it) or 1 (right of it).
export interface SideTarget {
  pos: number
  index: number
}

// The dragged block as a column can hold it. A list item takes a list of its kind along.
function blockForColumn({ node, $from }: NodeSelection): Node | null {
  if (!node.isBlock) return null
  const { column } = node.type.schema.nodes
  if (column.validContent(Fragment.from(node))) return node
  const wrapped = $from.parent.copy(Fragment.from(node))
  return $from.parent.type.validContent(wrapped.content) && column.validContent(Fragment.from(wrapped)) ? wrapped : null
}

// Moves the dragged block (or copies it, unless `moved`) into a column of its own beside
// the target. Null when it can't go there: next to itself, beside an empty line, or beside
// a layout that has all the columns it can.
export function dropBeside(state: EditorState, dragged: NodeSelection, target: SideTarget, moved: boolean): Transaction | null {
  const { column, columnList } = state.schema.nodes
  const { $from } = dragged
  const block = blockForColumn(dragged)
  const beside = state.doc.nodeAt(target.pos)
  // An empty line makes an empty column, which wouldn't stay (see Columns).
  if (!block || isEmptyLine(block) || !beside || isEmptyLine(beside)) return null

  // The last block of a column takes the column with it.
  const takesColumn = moved && $from.parent.type === column && $from.parent.childCount === 1
  const tr = state.tr
  const removeDragged = () => {
    if (takesColumn) tr.delete($from.before(), $from.after())
    else if (moved) tr.deleteRange(dragged.from, dragged.to)
  }

  let blockPos: number
  if (beside.type === columnList) {
    // Moving a whole column within its layout leaves the number of columns as it is.
    const ownIndex = takesColumn && $from.before(1) === target.pos ? $from.index(1) : null
    if (ownIndex !== null && (target.index === ownIndex || target.index === ownIndex + 1)) return null
    if (beside.childCount - (ownIndex === null ? 0 : 1) >= MAX_COLUMNS) return null

    let at = target.pos + 1
    for (let i = 0; i < target.index; i++) at += beside.child(i).nodeSize
    removeDragged()
    at = tr.mapping.map(at)
    // A column that is only moved keeps its width.
    tr.insert(at, column.create(ownIndex === null ? null : $from.parent.attrs, block))
    blockPos = at + 1
  } else {
    removeDragged()
    const { pos, deletedAfter } = tr.mapping.mapResult(target.pos)
    // The block was dropped beside itself, or beside what held nothing else.
    if (deletedAfter) return null
    // Read again: the block may have been taken out of it.
    const rest = tr.doc.nodeAt(pos)
    if (!rest || !column.validContent(Fragment.from(rest))) return null

    const blocks = target.index === 0 ? [block, rest] : [rest, block]
    tr.replaceWith(pos, pos + rest.nodeSize, columnList.create(null, blocks.map((content) => column.create(null, content))))
    // Into the list and the column, past the other column if that comes first.
    blockPos = pos + 2 + (target.index === 0 ? 0 : rest.nodeSize + 2)
  }

  // As after any drop.
  if (NodeSelection.isSelectable(block)) tr.setSelection(NodeSelection.create(tr.doc, blockPos))
  return tr
}
