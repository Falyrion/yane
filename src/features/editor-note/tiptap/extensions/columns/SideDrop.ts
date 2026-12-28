// -----------------------------------------------------------------------
// SideDrop extension
//
// Dragging a block to the left or right edge of another one puts the two side by side,
// and to the edge of a column adds a column there (see dropBeside for what it does to the
// note). A vertical line shows where the block will land, in place of the horizontal one
// of an ordinary drop, which style/main.css hides while there is a vertical one.
//
// Only the edge zones inside a block count, not the gutter left of it: the drag handle
// sits there, so a block that is dragged straight up or down is still just moved. The gap
// between two columns is split for the same reason. Its right half, with the handle of
// the column after it, is that column's gutter; its left half belongs to the column before.
// -----------------------------------------------------------------------

import { Extension } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

import { isMacOS } from '@/shared/platform'
import { isNarrowScreen } from '@/shared/screen'
import { dropBeside, type SideTarget } from './dropBeside'

export const SIDE_DROP_LINE_CLASS = 'note-side-drop-line'

// How far an edge zone reaches into a block, in px and at most as a share of its width.
// Narrower on the left, where text starts.
const LEFT_ZONE = { px: 28, share: 0.15 }
const RIGHT_ZONE = { px: 56, share: 0.2 }

// Between the line and the outer edge of what it's next to, in px.
const LINE_DISTANCE = 8
const LINE_WIDTH = 3

type Box = Pick<DOMRect, 'left' | 'right'>

const zoneWidth = ({ left, right }: Box, { px, share }: typeof LEFT_ZONE) => Math.min(px, (right - left) * share)

// Which column a block dropped at `x` becomes, given the boxes of the columns there are
// (or of the one block), or null when `x` is at none of their edges.
export function sideIndexAt(x: number, boxes: Box[]): number | null {
  for (const [i, box] of boxes.entries()) {
    if (x < box.left) return null
    if (x < box.left + zoneWidth(box, LEFT_ZONE)) return i
    const next = boxes[i + 1]
    const end = next ? (box.right + next.left) / 2 : Infinity
    if (x < end) return x > box.right - zoneWidth(box, RIGHT_ZONE) ? i + 1 : null
  }
  return null
}

// Where the line goes for that index: in the middle of a gap, or just outside.
export function sideLineX(index: number, boxes: Box[]): number {
  if (index === 0) return boxes[0].left - LINE_DISTANCE
  if (index === boxes.length) return boxes[index - 1].right + LINE_DISTANCE
  return (boxes[index - 1].right + boxes[index].left) / 2
}

interface Side {
  target: SideTarget
  line: { x: number; top: number; bottom: number }
}

function boxOf(view: EditorView, pos: number): DOMRect | null {
  const dom = view.nodeDOM(pos)
  return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null
}

// The edge at a point, of a block directly in the note or of a column.
function sideAt(view: EditorView, x: number, y: number): Side | null {
  const positions: number[] = []
  view.state.doc.forEach((_node, pos) => positions.push(pos))

  // Blocks follow one another down the page, so halving finds the one at this height
  // without measuring them all.
  let low = 0
  let high = positions.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const pos = positions[middle]
    const box = boxOf(view, pos)
    if (!box) return null
    if (y < box.top) high = middle - 1
    else if (y > box.bottom) low = middle + 1
    else {
      const node = view.state.doc.child(middle)
      const boxes: Box[] = []
      let bottom = box.bottom
      if (node.type.name === 'columnList') {
        node.forEach((_column, offset) => {
          const columnBox = boxOf(view, pos + 1 + offset)
          if (columnBox) boxes.push(columnBox)
        })
        if (boxes.length !== node.childCount) return null
        // Down to the lowest block: the margin below it is inside the columns.
        const lastBlocks = (view.nodeDOM(pos) as HTMLElement).querySelectorAll('.note-column__content > :last-child')
        bottom = Math.max(...Array.from(lastBlocks, (block) => block.getBoundingClientRect().bottom))
      } else {
        boxes.push(box)
      }
      const index = sideIndexAt(x, boxes)
      if (index === null) return null
      return { target: { pos, index }, line: { x: sideLineX(index, boxes), top: box.top, bottom } }
    }
  }
  return null
}

// The block of the editor that is being dragged, or null for text, files, and anything
// from outside. ProseMirror's types leave out `node`, which is what a drag that didn't
// start from the selection goes by.
function draggedBlock(view: EditorView): NodeSelection | null {
  if (!view.dragging) return null
  const dragged = (view.dragging as { node?: NodeSelection }).node ?? view.state.selection
  if (!(dragged instanceof NodeSelection)) return null
  return view.state.doc.nodeAt(dragged.from) === dragged.node ? dragged : null
}

// The edge an event is at, with the change that dropping there makes.
function sideDropAt(view: EditorView, event: DragEvent, moved: boolean) {
  // Columns are below each other there.
  if (!view.editable || isNarrowScreen.value) return null
  const dragged = draggedBlock(view)
  const side = dragged && sideAt(view, event.clientX, event.clientY)
  const tr = side && dropBeside(view.state, dragged, side.target, moved)
  return tr ? { ...side, tr } : null
}

// The line, next to the editor like the ordinary drop indicator. Each place gets a new
// element, so its animation runs again.
function createLine(view: EditorView) {
  let element: HTMLElement | null = null
  let shown = ''

  function hide() {
    element?.remove()
    element = null
    shown = ''
  }

  function show({ x, top, bottom }: Side['line']) {
    const parent = view.dom.offsetParent
    if (!(parent instanceof HTMLElement)) return
    const origin = parent.getBoundingClientRect()
    const left = x - LINE_WIDTH / 2 - origin.left + parent.scrollLeft
    const place = `left:${left}px;top:${top - origin.top + parent.scrollTop}px;width:${LINE_WIDTH}px;height:${bottom - top}px`
    if (place === shown) return
    hide()
    element = document.createElement('div')
    element.className = SIDE_DROP_LINE_CLASS
    element.style.cssText = place
    parent.append(element)
    shown = place
  }

  return { show, hide }
}

export const SideDrop = Extension.create({
  name: 'sideDrop',

  // Before other extensions handle the drop.
  priority: 1000,

  addProseMirrorPlugins() {
    let line: ReturnType<typeof createLine> | null = null

    return [
      new Plugin({
        key: new PluginKey('sideDrop'),
        props: {
          handleDOMEvents: {
            dragover(view, event) {
              // The keys ProseMirror copies on instead of moving.
              const moved = !(isMacOS() ? event.altKey : event.ctrlKey)
              const side = sideDropAt(view, event, moved)
              if (side) line?.show(side.line)
              else line?.hide()
              return false
            },
            dragleave(view, event) {
              if (!(event.relatedTarget instanceof Node) || !view.dom.contains(event.relatedTarget)) line?.hide()
              return false
            },
          },
          handleDrop(view, event, _slice, moved) {
            const side = sideDropAt(view, event, moved)
            if (!side) return false
            view.focus()
            view.dispatch(side.tr.setMeta('uiEvent', 'drop'))
            return true
          },
        },
        view(view) {
          line = createLine(view)
          const hide = () => line?.hide()
          // On the document: a drag can also end outside the editor.
          document.addEventListener('dragend', hide, true)
          document.addEventListener('drop', hide, true)
          return {
            destroy() {
              hide()
              document.removeEventListener('dragend', hide, true)
              document.removeEventListener('drop', hide, true)
            },
          }
        },
      }),
    ]
  },
})
