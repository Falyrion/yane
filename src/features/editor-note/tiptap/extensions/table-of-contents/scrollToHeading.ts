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
//   - SMOOTH scroll, animated by hand. Programmatic smooth scrolling
//     (scrollIntoView / scrollTo with behavior: 'smooth') is a no-op in the
//     Tauri/Chromium webview, so we step scrollTop ourselves on animation frames.
//     The target is re-measured every frame from the live heading, so a layout
//     shift mid-flight (an image loading) still lands on the heading. A new click
//     takes over from the current position; the user's own wheel / touch / key /
//     scrollbar input cancels the animation; reduced-motion jumps instantly.

// Breathing room between the sticky TopBar and the heading it scrolls to.
const SCROLL_GAP = 12

// Animation length grows with the distance, within these bounds (ms).
const MIN_DURATION = 220
const MAX_DURATION = 650
// Extra ms per pixel travelled, before clamping to the bounds above.
const DURATION_PER_PX = 0.35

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

  // Where the container must scroll to for the heading to sit just below the
  // sticky TopBar (measured live, its height varies), clamped to what can scroll.
  const targetTop = () => {
    const wanted =
      container.scrollTop +
      el.getBoundingClientRect().top -
      container.getBoundingClientRect().top -
      headingTopInset(container)
    return Math.max(0, Math.min(wanted, container.scrollHeight - container.clientHeight))
  }

  cancelScrollAnimation()

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    container.scrollTop = targetTop()
    return
  }

  animateScroll(container, targetTop)
}

// ---------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------

// Cancels the running animation, if any (set by animateScroll).
let cancelRunning: (() => void) | null = null

function cancelScrollAnimation(): void {
  cancelRunning?.()
  cancelRunning = null
}

// Ease-in-out cubic: gentle start and landing.
function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

// Input that means the user is scrolling themselves, so we stop fighting them.
// pointerdown covers grabbing the scrollbar.
const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

function animateScroll(container: HTMLElement, targetTop: () => number): void {
  const start = container.scrollTop
  const distance = Math.abs(targetTop() - start)
  if (distance < 1) {
    container.scrollTop = targetTop()
    return
  }

  const duration = Math.min(MAX_DURATION, Math.max(MIN_DURATION, MIN_DURATION + distance * DURATION_PER_PX))
  let startTime: number | null = null
  let frame = 0

  const stop = () => {
    cancelAnimationFrame(frame)
    for (const type of USER_SCROLL_EVENTS) container.removeEventListener(type, onUserInput)
    if (cancelRunning === stop) cancelRunning = null
  }
  function onUserInput() {
    stop()
  }

  const step = (now: number) => {
    if (startTime === null) startTime = now
    const progress = Math.min(1, (now - startTime) / duration)
    const target = targetTop()
    container.scrollTop = start + (target - start) * ease(progress)
    if (progress < 1) frame = requestAnimationFrame(step)
    else stop()
  }

  for (const type of USER_SCROLL_EVENTS) container.addEventListener(type, onUserInput, { passive: true })
  cancelRunning = stop
  frame = requestAnimationFrame(step)
}
