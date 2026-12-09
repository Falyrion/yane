import {
  TableOfContents as BaseTableOfContents,
  getHierarchicalIndexes,
  type TableOfContentData,
} from '@tiptap/extension-table-of-contents'
import { headingTopInset } from './scrollToHeading'

// Allowance for offsetTop being rounded to whole pixels, so a heading scrolled
// exactly onto the line still counts as reached.
const ROUNDING_SLACK = 2

/**
 * The scroll source handed to the extension.
 *
 * The extension marks a heading active once `scrollParent.scrollY >=
 * heading.offsetTop`. That only works when the headings' offsetParent is the
 * scroller itself. Here it isn't: `offsetTop` is measured from the positioned
 * `.ProseMirror` element, which starts well down the `.main-content` scroller
 * (below the banner and title). It also ignores the sticky TopBar. Comparing the
 * raw scrollTop would light up a heading long before it reaches the top.
 *
 * So instead of the element we hand it a small stand-in. It forwards the scroll
 * listener to `.main-content`, and reports a `scrollY` in the headings' own
 * frame: how far the line under the TopBar has travelled into the editor. That
 * line is the one `scrollHeadingIntoView` lands a heading on, so jumping to a
 * heading makes it the active one.
 */
function noteScrollSource() {
  const scroller = () => document.querySelector<HTMLElement>('.main-content')

  return {
    addEventListener: (type: string, fn: EventListener) => scroller()?.addEventListener(type, fn),
    removeEventListener: (type: string, fn: EventListener) => scroller()?.removeEventListener(type, fn),
    get scrollY() {
      const el = scroller()
      if (!el) return window.scrollY
      // The frame the extension's offsetTop values are measured from.
      const frame = el.querySelector<HTMLElement>('[data-toc-id]')?.offsetParent
      const frameTop = frame
        ? frame.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop
        : 0
      return el.scrollTop + headingTopInset(el) + ROUNDING_SLACK - frameTop
    },
  }
}

/**
 * Table of contents (@tiptap/extension-table-of-contents).
 *
 * The extension is headless: it collects the document's headings and pushes the
 * anchor list to `onUpdate` (also on scroll, so `isActive`/`isScrolledOver` stay
 * current). We render the mini-map from that list. It is a column of
 * bars that expands to the heading titles on hover (see EditorTableOfContents.vue).
 *
 * - `getHierarchicalIndexes` numbers the anchors as a nested outline (1, 1.1, etc.),
 *   which we use for indentation depth.
 * - `scrollParent` follows the note's scroll container (`.main-content`, see
 *   PageWithSidebar.vue), through the stand-in above so the active heading is
 *   the last one that has passed under the TopBar.
 *
 * NOTE: the extension assigns each heading a stable `data-toc-id` attribute (via
 * a transaction), so opening a note that has headings adds those ids to the
 * document once, a one-time, idempotent change that persists in the note JSON.
 */
export function createTableOfContents(onUpdate: (data: TableOfContentData) => void) {
  return BaseTableOfContents.configure({
    getIndex: getHierarchicalIndexes,
    // Not a real Window: the extension only reads `scrollY` and adds/removes the
    // scroll listener, which is all the stand-in provides.
    scrollParent: () => noteScrollSource() as unknown as Window,
    onUpdate: (data) => onUpdate(data),
  })
}
