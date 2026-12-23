// The kinds of page the tree can hold. Each opens in its own editor. Defined by the
// storage feature, as the workspace database only accepts these.
import type { PageType } from '@/features/storage'
export { PAGE_TYPES, type PageType } from '@/features/storage'

// A note's banner (cover) image. `file` is the name of the image in media/images/
// (`<uuid>.<ext>`), never a path, so it survives the workspace moving. `offsetY` is the
// vertical crop position in percent (0 = top, 100 = bottom). Only notes use it,
// whiteboards ignore it.
export interface PageBanner {
  file: string
  offsetY: number
}

// A single page in the tree. Every node is a page (there is no folder type): it may
// nest other pages under `children`. `type`, `title`, `icon` and `banner` are the
// page's, as the workspace store keeps them, so the sidebar, page-reference blocks and
// the home page's cards can render without opening the page.
export interface PageNode {
  uuid: string,
  type: PageType,
  title: string,
  icon?: string,
  banner?: PageBanner,
  children?: PageNode[]
}
