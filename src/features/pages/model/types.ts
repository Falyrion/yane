// The kinds of page the tree can hold. Each opens in its own editor. Defined by the
// storage feature, as the workspace database only accepts these.
import type { PageType } from '@/features/storage'
export { PAGE_TYPES, type PageType } from '@/features/storage'

// A note's banner (cover) image. `file` is the name of the image in the page's own
// folder (`banner.<ext>`), never a path, so it survives the workspace moving.
// `offsetY` is the vertical crop position in percent (0 = top, 100 = bottom).
// Only notes use it, whiteboards ignore it.
export interface PageBanner {
  file: string
  offsetY: number
}

// A single page in the tree. Every node is a page (there is no folder type): it
// has its own notes/<uuid>/ folder and may nest other pages under `children`.
// `type`, `title`, `icon` and `banner` are a copy of the page's own meta.json, kept
// here so the sidebar and page-reference blocks can render without opening the
// file. meta.json remains the source of truth.
export interface PageNode {
  uuid: string,
  type: PageType,
  title: string,
  icon?: string,
  banner?: PageBanner,
  children?: PageNode[]
}

export interface NotesIndex {
  pages: PageNode[]
}
