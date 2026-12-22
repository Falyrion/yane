// -----------------------------------------------------------------------
// Page files
//
// A page is a row of the workspace store (its type, title, icon and place in the tree)
// with its body, the serialized content with no wrapper (e.g. a note's TipTap document).
// Its folder, notes/<uuid>/, holds its media files and a meta.json for the banner:
//   meta.json     { version, type, title, icon?, banner? }
// meta.json repeats the type, title and icon so a copy of the folder reads as a page on
// its own, with the body next to it as content.json (as a template does). The body stays
// opaque here: an editor passes in what counts as valid content for its type.
//
// These helpers turn what was read into either a usable page or a named failure. There
// is deliberately no fallback to an empty page: a caller that treated a bad body as empty
// would save over it and delete its assets.
// -----------------------------------------------------------------------

import { PAGE_TYPES, type PageBanner, type PageType } from './types'
import { i18n } from '@/shared/i18n'

export const META_VERSION = 1

// The format version of a page body as this build writes it, kept with the body in the
// workspace store so an older format can be recognised later. Notes and whiteboard scenes
// are both at their first.
export const CONTENT_VERSION = 1

export interface PageMeta {
  version: number
  type: PageType
  title: string
  icon?: string
  banner?: PageBanner
}

// In a page folder copy (a template), the banner's file is a bare `banner.<ext>` name.
// Anything else (a path, another file of the page) is refused, since the name is joined
// into a path on disk.
const BANNER_FILE = /^banner\.[a-z0-9]{1,5}$/

// Read a stored banner. Returns null for anything that isn't one. A crop position
// outside 0–100 is pulled back into range rather than failing the whole page.
export function parseBanner(value: unknown): PageBanner | null {
  if (!value || typeof value !== 'object') return null
  const b = value as Record<string, unknown>
  if (typeof b.file !== 'string' || !BANNER_FILE.test(b.file)) return null
  if (typeof b.offsetY !== 'number' || !Number.isFinite(b.offsetY)) return null
  return { file: b.file, offsetY: Math.min(100, Math.max(0, b.offsetY)) }
}

// Serialized empty TipTap document: the body of a freshly created note.
export const NOTE_INITIAL_CONTENT = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })

// Serialized empty scene: the body of a freshly created whiteboard. A new board shows its
// grid and snaps to it. Boards saved without these settings keep both off, as they were.
export const WHITEBOARD_INITIAL_CONTENT = JSON.stringify({ version: 1, settings: { showGrid: true, snapToGrid: true }, items: [] })

export const INITIAL_CONTENT: Record<PageType, string> = {
  note: NOTE_INITIAL_CONTENT,
  whiteboard: WHITEBOARD_INITIAL_CONTENT,
}

// The meta of a freshly created page. Its title is "Untitled" in the app's language
// at the time, and saved as such.
export function createMeta(type: PageType): PageMeta {
  return { version: META_VERSION, type, title: i18n.global.t('common.untitled') }
}

// Parse a stored meta.json. Returns null for anything that isn't a well-formed
// meta of a version this build understands.
export function parseMeta(raw: string): PageMeta | null {
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    return null
  }
  if (!obj || typeof obj !== 'object') return null

  const m = obj as Record<string, unknown>
  if (m.version !== META_VERSION) return null
  if (!PAGE_TYPES.includes(m.type as PageType)) return null
  if (typeof m.title !== 'string') return null
  if (m.icon !== undefined && typeof m.icon !== 'string') return null
  const banner = m.banner === undefined ? undefined : parseBanner(m.banner)
  if (banner === null) return null

  const meta: PageMeta = { version: m.version, type: m.type as PageType, title: m.title }
  if (m.icon) meta.icon = m.icon as string
  if (banner) meta.banner = banner
  return meta
}

export function serializeMeta(meta: PageMeta): string {
  return JSON.stringify(meta, null, 2)
}

// -----------------------------------------------------------------------
// Load results
// -----------------------------------------------------------------------

export type PageLoadFailure = 'missing' | 'corrupt' | 'wrong-type' | 'unreadable'

export type PageLoadResult =
  | { status: 'ok', meta: PageMeta, content: string }
  | { status: PageLoadFailure }

// Judge a stored body: it must parse and pass the editor's check on its shape.
export function resolveContent(
  text: string,
  isValidContent: (parsed: unknown) => boolean,
): { status: 'ok', content: string } | { status: 'corrupt' } {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { status: 'corrupt' }
  }
  if (!isValidContent(parsed)) return { status: 'corrupt' }
  return { status: 'ok', content: text }
}
