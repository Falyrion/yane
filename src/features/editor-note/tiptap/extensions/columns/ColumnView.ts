// -----------------------------------------------------------------------
// ColumnView
//
// The node view of a `column`: its blocks, and a strip in the middle of the gap before it
// that is dragged to change the widths of the two columns beside it (a double click makes
// all of the layout's columns equal again). The first column's strip is hidden.
//
// The strip lies above the drag handle, which shares the gap, between the handle's two
// icons. While it's dragged only the elements change; the note does once, at the end, so
// that is one step to undo.
//
// Copied HTML doesn't come from here but from the node's renderHTML.
// -----------------------------------------------------------------------

import type { NodeViewRendererProps } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { NodeView, ViewMutationRecord } from '@tiptap/pm/view'

// The least a column can be, as a share of the layout's width. The same as the min-width
// of `.note-column` in style/main.css.
const MIN_SHARE = 0.15

const DEFAULT_WIDTH = 1

// The `width`s of a layout's columns once the gap before column `index` has moved by
// `delta`, all measured in px. Widths are relative to each other and add up to the number
// of columns, so a column that is added later, with a width of 1, gets its fair share.
export function widthsAfterResize(measured: number[], index: number, delta: number, min: number): number[] {
  const before = measured[index - 1]
  const both = before + measured[index]
  const moved = Math.max(min, Math.min(both - min, before + delta))
  const total = measured.reduce((sum, width) => sum + width, 0)
  return measured.map((width, i) => {
    const px = i === index - 1 ? moved : i === index ? both - moved : width
    return Math.round((px / total) * measured.length * 1000) / 1000
  })
}

export function createColumnView({ node: initialNode, editor, getPos }: NodeViewRendererProps): NodeView {
  let node = initialNode
  let stopDragging: (() => void) | null = null

  const dom = document.createElement('div')
  dom.className = 'note-column'
  const resizer = document.createElement('div')
  resizer.className = 'note-column__resizer'
  resizer.contentEditable = 'false'
  const contentDOM = document.createElement('div')
  contentDOM.className = 'note-column__content'
  dom.append(resizer, contentDOM)

  const setWidth = (element: HTMLElement, width: number) => element.style.setProperty('--_column-width', String(width))
  setWidth(dom, node.attrs.width)

  // The layout's column elements, this one included.
  const columns = () => Array.from(dom.parentElement?.children ?? []).filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches('.note-column'))

  // The layout this column is in, and where.
  function layout(): { node: ProseMirrorNode; pos: number } | null {
    const pos = getPos()
    if (pos === undefined) return null
    const $pos = editor.state.doc.resolve(pos)
    return { node: $pos.parent, pos: $pos.before() }
  }

  function saveWidths(widths: number[]) {
    const list = layout()
    if (!list || list.node.childCount !== widths.length) return
    const { tr } = editor.state
    list.node.forEach((column, offset, i) => {
      if (column.attrs.width !== widths[i]) tr.setNodeAttribute(list.pos + 1 + offset, 'width', widths[i])
    })
    if (tr.docChanged) editor.view.dispatch(tr)
  }

  function startDragging(event: PointerEvent) {
    if (event.button !== 0 || !editor.isEditable || stopDragging) return
    // Keeps the caret where it is.
    event.preventDefault()

    const elements = columns()
    const index = elements.indexOf(dom)
    if (index < 1) return
    const measured = elements.map((el) => el.getBoundingClientRect().width)
    const min = (dom.parentElement?.getBoundingClientRect().width ?? 0) * MIN_SHARE
    let widths: number[] | null = null

    // It would stay behind where the column was.
    editor.view.dispatch(editor.state.tr.setMeta('hideDragHandle', true))
    resizer.setPointerCapture(event.pointerId)
    resizer.classList.add('is-resizing')

    const move = (e: PointerEvent) => {
      if (!widths && e.clientX === event.clientX) return
      widths = widthsAfterResize(measured, index, e.clientX - event.clientX, min)
      elements.forEach((el, i) => setWidth(el, widths![i]))
    }
    const finish = () => {
      stop()
      if (widths) saveWidths(widths)
    }
    // Puts the elements back to what the note says.
    const cancel = () => {
      stop()
      layout()?.node.forEach((column, _offset, i) => {
        if (elements[i]) setWidth(elements[i], column.attrs.width)
      })
    }
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
    function stop() {
      stopDragging = null
      resizer.classList.remove('is-resizing')
      resizer.removeEventListener('pointermove', move)
      resizer.removeEventListener('pointerup', finish)
      resizer.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', onKeydown, true)
    }

    resizer.addEventListener('pointermove', move)
    resizer.addEventListener('pointerup', finish)
    resizer.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', onKeydown, true)
    stopDragging = stop
  }

  resizer.addEventListener('pointerdown', startDragging)
  resizer.addEventListener('dblclick', () => saveWidths(columns().map(() => DEFAULT_WIDTH)))

  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== node.type) return false
      node = next
      setWidth(dom, node.attrs.width)
      return true
    },
    // The mouse on the strip is ours alone, or the drag handle would jump to the column
    // before it on the way across the gap. Not a dragged block, which can be dropped there.
    stopEvent: (event) => event.target === resizer && !(event instanceof DragEvent),
    ignoreMutation: (mutation: ViewMutationRecord) => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy: () => stopDragging?.(),
  }
}
