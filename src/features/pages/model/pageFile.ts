// -----------------------------------------------------------------------
// Page files
//
// A page lives on disk in its own folder, notes/<uuid>/, as two files:
//   meta.json     { version, type, title, icon?, banner? }
//   content.json  the page's body with no wrapper (e.g. a note's TipTap document)
//
// The page tree (the workspace store) is the source of truth for the type, title and
// icon; meta.json is for the banner, and repeats the rest so the folder reads as a page
// on its own (as a template does). The body stays opaque here: an editor passes in what
// counts as valid content for its type.
//
// These helpers turn what came off disk into either a usable page or a named
// failure. There is deliberately no fallback to an empty page: a caller that
// treated a bad file as empty would save over it and delete its assets.
// -----------------------------------------------------------------------

import { PAGE_TYPES, type PageBanner, type PageType } from './types'
import { i18n } from '@/shared/i18n'

export const META_VERSION = 1

export interface PageMeta {
  version: number
  type: PageType
  title: string
  icon?: string
  banner?: PageBanner
}

// A banner's file is a bare `banner.<ext>` name in the page folder. Anything else
// (a path, another file of the page) is refused, since the name is joined into a
// path on disk.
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

// The outcome of reading one file: its text, or why there is none.
export type PageFileRead =
  | { kind: 'ok', text: string }
  | { kind: 'missing' }
  | { kind: 'unreadable' }

export type PageLoadFailure = 'missing' | 'corrupt' | 'wrong-type' | 'unreadable'

export type PageLoadResult =
  | { status: 'ok', meta: PageMeta, content: string }
  | { status: PageLoadFailure }

// Judge a read meta.json against the type the opening editor expects.
export function resolveMeta(
  read: PageFileRead,
  expectedType: PageType,
): { status: 'ok', meta: PageMeta } | { status: PageLoadFailure } {
  if (read.kind !== 'ok') return { status: read.kind }

  const meta = parseMeta(read.text)
  if (!meta) return { status: 'corrupt' }
  if (meta.type !== expectedType) return { status: 'wrong-type' }
  return { status: 'ok', meta }
}

// Judge a read content.json: it must parse and pass the editor's check on the
// shape of its body.
export function resolveContent(
  read: PageFileRead,
  isValidContent: (parsed: unknown) => boolean,
): { status: 'ok', content: string } | { status: PageLoadFailure } {
  if (read.kind !== 'ok') return { status: read.kind }

  let parsed: unknown
  try {
    parsed = JSON.parse(read.text)
  } catch {
    return { status: 'corrupt' }
  }
  if (!isValidContent(parsed)) return { status: 'corrupt' }
  return { status: 'ok', content: read.text }
}
