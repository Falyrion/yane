// -----------------------------------------------------------------------
// Lining the drag handle up with a block's first line
//
// TipTap places the handle (floating-ui, "left-start") with its top level with
// the top of the block's box. Where a block's first line sits in that box differs
// from block to block (a heading's tall line, a callout's padding, a code block's
// toolbar), so the handle is moved down until its middle is level with the middle
// of the block's first line.
//
// The first line is the first of these, in document order:
//   - an element marked with `data-drag-handle-anchor`: its whole box. Node views
//     whose content isn't editable text mark the part the handle should line up
//     with (a math formula, a timeline's title, a PDF's row, a TOC's first row,
//     a code block's toolbar);
//   - the first character of editable text (text in contenteditable="false" parts,
//     such as a callout's emoji or a code block's line numbers, doesn't count);
//   - a <br>, which is what an empty line of text holds.
// A divider lines up with its line. A block with none of these (an image, a
// whiteboard, an HTML embed, a diagram) keeps the handle at its top.
// -----------------------------------------------------------------------

const ANCHOR_ATTRIBUTE = 'data-drag-handle-anchor'

// The box of a visible element, or null for one with no height (hidden, or not
// laid out yet), so the search moves on.
function visibleRect(el: Element): DOMRect | null {
  const rect = el.getBoundingClientRect()
  return rect.height > 0 ? rect : null
}

// The box of the first non-space character of a text node.
function firstCharacterRect(text: Text): DOMRect | null {
  const index = text.data.search(/\S/)
  if (index === -1) return null

  const range = document.createRange()
  range.setStart(text, index)
  range.setEnd(text, index + 1)
  const rect = range.getClientRects()[0]
  return rect && rect.height > 0 ? rect : null
}

// Walks `parent`'s children in document order for the first line (see above).
// `editable` is false inside contenteditable="false" parts, where only marked
// elements count.
function findFirstLine(parent: Element, editable: boolean): DOMRect | null {
  for (const child of parent.childNodes) {
    if (child instanceof Text) {
      const rect = editable ? firstCharacterRect(child) : null
      if (rect) return rect
      continue
    }
    if (!(child instanceof HTMLElement)) continue

    if (child.hasAttribute(ANCHOR_ATTRIBUTE)) {
      const rect = visibleRect(child)
      if (rect) return rect
      continue
    }
    if (child.tagName === 'BR') {
      const rect = editable ? visibleRect(child) : null
      if (rect) return rect
      continue
    }

    const childEditable =
      child.contentEditable === 'false' ? false : child.contentEditable === 'true' ? true : editable
    const rect = findFirstLine(child, childEditable)
    if (rect) return rect
  }
  return null
}

// The middle of a block's first line, in viewport pixels, or null when the block
// has none.
export function firstLineMiddle(block: HTMLElement): number | null {
  // A divider's line may be as thin as its border, so its box counts at any height.
  const rect =
    block.tagName === 'HR'
      ? block.getBoundingClientRect()
      : block.hasAttribute(ANCHOR_ATTRIBUTE)
        ? visibleRect(block)
        : findFirstLine(block, block.contentEditable !== 'false')
  return rect ? rect.top + rect.height / 2 : null
}

// The parts of floating-ui's middleware API used here (the package is TipTap's
// dependency, not ours, so its types aren't imported).
interface MiddlewareState {
  y: number
  rects: { floating: { height: number } }
  elements: { reference: { getBoundingClientRect(): DOMRect } }
}

// A floating-ui middleware that moves the handle down so its middle is level with
// the first line of the block `getBlock` returns (the block the handle is being
// placed next to). The handle's own height is measured, so its icons' size can
// change freely.
export function alignToFirstLine(getBlock: () => HTMLElement | null) {
  return {
    name: 'alignToFirstLine',
    fn({ y, rects, elements }: MiddlewareState) {
      const block = getBlock()
      const middle = block ? firstLineMiddle(block) : null
      if (middle === null) return {}

      const blockTop = elements.reference.getBoundingClientRect().top
      return { y: y + middle - blockTop - rects.floating.height / 2 }
    },
  }
}
