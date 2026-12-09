// Shared "scroll a heading into view" used by both the in-document TOC block
// (EditorTocBlock.vue) and the side mini-map (EditorTableOfContents.vue), so the
// two can't drift. Takes a table-of-contents item (from the extension) and brings
// its heading to the top of the note's scroll area, just below the sticky TopBar.
//
// Robustness matters here because both the heading reference and the scroll
// container can shift under us:
//
//   - LIVE heading lookup. The extension captures each heading's DOM node at
//     compute time (view.domAtPos); ProseMirror can later re-create that node,
//     leaving the captured `item.dom` detached. And a detached element reports
//     all-zero rects, which would make every click scroll toward the very top by
//     a fixed amount (and do nothing when already there). So we re-resolve the
//     heading from the document by its stable `data-toc-id` and only fall back to
//     `item.dom` if that fails.
//
//   - ACTUAL scroll container. Rather than assume a specific element, we walk up
//     from the heading to the nearest genuinely scrollable ancestor (the element
//     whose bar the user drags) and scroll that. This keeps working if the note's
//     layout changes, and avoids setting scrollTop on an element that doesn't
//     actually scroll.
//
//   - STICKY TopBar. The page's breadcrumb bar (see TopBar.vue) is position:sticky
//     at the top of that container, so a heading scrolled flush to the top edge
//     would sit hidden behind it. We subtract the bar's current height plus a gap.
//
// We set scrollTop directly rather than scrollIntoView({ behavior: 'smooth' }),
// because programmatic smooth scrolling is a no-op in the Tauri/Chromium webview.

// Breathing room between the sticky TopBar and the heading it scrolls to.
const SCROLL_GAP = 12

type TocItem = { id?: string; dom?: HTMLElement | null } | null | undefined

// The nearest ancestor of `el` that actually scrolls vertically, falling back to
// the known note pane and then the document scroller.
function scrollParentOf(el: HTMLElement): HTMLElement {
  let node: HTMLElement | null = el.parentElement
  while (node) {
    const overflowY = getComputedStyle(node).overflowY
    const scrolls = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
    if (scrolls && node.scrollHeight > node.clientHeight) return node
    node = node.parentElement
  }
  return (
    document.querySelector<HTMLElement>('.main-content') ||
    (document.scrollingElement as HTMLElement | null) ||
    document.documentElement
  )
}

// How far below the container's top edge a jumped-to heading lands: the sticky
// TopBar's current height plus the gap. The active-heading tracking in
// TableOfContents.ts uses the same line, so a heading you jump to is the one
// that lights up.
export function headingTopInset(container: HTMLElement): number {
  const header = container.querySelector<HTMLElement>('.top-bar')
  return (header ? header.getBoundingClientRect().height : 0) + SCROLL_GAP
}

export function scrollHeadingIntoView(item: TocItem): void {
  // Prefer the live element (by stable toc id) over the possibly-stale captured
  // node, so a re-created heading can't send us to a detached, zero-rect node.
  const live =
    item?.id ? document.querySelector<HTMLElement>(`[data-toc-id="${CSS.escape(item.id)}"]`) : null
  const el = live || item?.dom
  if (!el) return

  const container = scrollParentOf(el)

  // Keep the heading clear of the sticky TopBar (measured live, its height varies).
  const offset = headingTopInset(container)

  container.scrollTop += el.getBoundingClientRect().top - container.getBoundingClientRect().top - offset
}
