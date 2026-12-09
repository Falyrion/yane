import { readTextFile, writeTextFile, mkdir } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { isTauri } from '@/shared/platform'
import { getNotesRoot } from '@/features/workspace'
import { isPageRemoved } from '@/features/pages'
import { pruneFolder } from '@/features/media'
import { coerceScene, createEmptyScene } from './canvas/scene'
import type { Scene } from './canvas/scene'
import type { JSONContent } from '@tiptap/core'

// ---------------------------------------------------------------------------
// Whiteboard storage (editor-agnostic)
// ---------------------------------------------------------------------------
// Where a whiteboard's scene lives on disk, under the (user-selectable) notes
// root, alongside the page that owns it. In a `boards/` subdirectory, so each
// kind of per-page asset keeps its own folder (images live in images/, see the media
// feature) and each GC only ever walks its own:
//   <notesRoot>/notes/<pageUuid>/boards/<boardUuid>.json
//
// The note stores only the board's own uuid as the whiteboard node's `src`, not
// the path. The path is page-local by construction (a board belongs to the page
// it's embedded in), so it's rebuilt at runtime from the owning page's uuid + the
// boards/ subdir. That keeps the on-disk layout an implementation detail of this
// module: reorganizing the folders never strands refs baked into old content.json
// files. The scene itself is loaded from / saved to the file by the node view
// (EditorWhiteboardBlock.vue), so drawing never dirties the page document, exactly as
// image bytes live outside the note JSON.
//
// This module is deliberately free of any editor imports (beyond the JSONContent
// type) so it can back the node view and the page-level GC from one place.
const NOTES_SUBDIR = 'notes'
const BOARDS_SUBDIR = 'boards'

// True when `src` is one of our stored board refs (a page-local uuid). A board node
// always carries one; this just rejects empty/garbage.
export function isBoardRef(src: unknown): src is string {
  return typeof src === 'string' && src.length > 0
}

// Resolve a board ref to its directory + scene-file absolute paths, given the page
// that owns it (notes/<pageUuid>/boards/<uuid>.json).
async function boardPaths(ref: string, pageUuid: string): Promise<{ dir: string; file: string }> {
  const dir = await join(getNotesRoot(), NOTES_SUBDIR, pageUuid, BOARDS_SUBDIR)
  return { dir, file: await join(dir, `${ref}.json`) }
}

// Build a fresh board ref for a new block, just the board's uuid. Synchronous so
// the insert command can use it directly; the file is written lazily on the first
// saveScene (an untouched, never-drawn board owns no file and loads as empty).
export function newBoardRef(): string {
  return crypto.randomUUID()
}

// Load a scene file by ref, resolved against its owning page. A missing /
// unreadable / malformed file collapses to an empty scene (never throws), so a
// board whose file was never written (or is corrupt) opens blank rather than
// breaking the node view. Outside Tauri (browser dev) there is no filesystem, so
// it also starts empty.
export async function loadScene(ref: string, pageUuid: string): Promise<Scene> {
  if (!isTauri()) return createEmptyScene()
  if (!isBoardRef(ref)) return createEmptyScene()

  try {
    const { file } = await boardPaths(ref, pageUuid)
    const raw = await readTextFile(file)
    return coerceScene(JSON.parse(raw))
  } catch {
    // Missing file (never drawn yet) or any read/parse error, open empty.
    return createEmptyScene()
  }
}

// Write a scene to its board file, creating the boards/ directory on first save.
// Returns false outside Tauri (no filesystem), for a non-board ref, or once the
// page is deleted (a pending save must not bring its folder back).
export async function saveScene(ref: string, scene: Scene, pageUuid: string): Promise<boolean> {
  if (!isTauri()) return false
  if (!isBoardRef(ref)) return false
  if (isPageRemoved(pageUuid)) return false

  const { dir, file } = await boardPaths(ref, pageUuid)
  await mkdir(dir, { recursive: true })
  await writeTextFile(file, JSON.stringify(scene))
  return true
}

// ---------------------------------------------------------------------------
// Duplicating boards
// ---------------------------------------------------------------------------
// A copied block must not share its board's file with the original, or the two
// would overwrite each other. So a duplicate gets a new ref and a copy of the file.

// Each open board's way to write an edit still waiting in its save debounce, by ref
// (see EditorWhiteboardBlock). Duplicating runs it first so the copy isn't an edit
// behind the board on screen.
const pendingSaves = new Map<string, () => Promise<void>>()

// Registers `flush` for the board `ref`. Returns a function that removes it.
export function trackPendingSave(ref: string, flush: () => Promise<void>): () => void {
  pendingSaves.set(ref, flush)
  return () => {
    if (pendingSaves.get(ref) === flush) pendingSaves.delete(ref)
  }
}

// A new board holding a copy of `ref`'s scene, in the same page. Returns its ref. A
// board that was never drawn on has no file, so its copy starts empty as well.
// Throws when the copy couldn't be written.
export async function duplicateBoard(ref: string, pageUuid: string): Promise<string> {
  const copy = newBoardRef()
  if (!isTauri() || !isBoardRef(ref)) return copy

  await pendingSaves.get(ref)?.()

  let raw: string
  try {
    raw = await readTextFile((await boardPaths(ref, pageUuid)).file)
  } catch {
    return copy
  }
  const { dir, file } = await boardPaths(copy, pageUuid)
  await mkdir(dir, { recursive: true })
  await writeTextFile(file, raw)
  return copy
}

// `node` with every whiteboard in it (itself included, at any depth) pointing at its
// own copy of the board, for inserting a duplicate of `node` into the same page.
export async function withCopiedBoards(node: JSONContent, pageUuid: string): Promise<JSONContent> {
  const result: JSONContent = { ...node }
  if (Array.isArray(node.content)) {
    result.content = await Promise.all(node.content.map((child) => withCopiedBoards(child, pageUuid)))
  }
  const src = node.attrs?.src
  if (node.type === 'whiteboardBlock' && isBoardRef(src)) {
    result.attrs = { ...node.attrs, src: await duplicateBoard(src, pageUuid) }
  }
  return result
}

// Walk a document node tree and collect every stored board ref it uses.
function collectBoardRefs(node: JSONContent, acc: Set<string>): Set<string> {
  const src = node.attrs?.src
  if (node.type === 'whiteboardBlock' && isBoardRef(src)) acc.add(src)
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectBoardRefs(child, acc)
  }
  return acc
}

// Garbage-collect a page's boards: delete the files in notes/<pageUuid>/boards/
// that `doc` no longer references. It runs on page load and on leave (see EditFile /
// useContentFile), never on the live edit, so undo can restore a just-deleted board
// within the session (its undo history is cleared on switch anyway).
export function pruneUnreferencedBoards(pageUuid: string, doc: JSONContent): Promise<void> {
  // A ref maps to the filename <uuid>.json in this page's boards dir.
  return pruneFolder(pageUuid, BOARDS_SUBDIR, () => {
    const keep = new Set<string>()
    for (const ref of collectBoardRefs(doc, new Set<string>())) keep.add(`${ref}.json`)
    return keep
  })
}
