import { activeWorkspaceStore } from '@/features/storage'
import { CONTENT_VERSION } from '@/features/pages'
import { coerceScene, createEmptyScene } from './canvas/scene'
import type { Scene } from './canvas/scene'
import type { JSONContent } from '@tiptap/core'

// ---------------------------------------------------------------------------
// Whiteboard storage (editor-agnostic)
// ---------------------------------------------------------------------------
// A whiteboard block's scene is a row of the workspace store (embedded_boards in the
// workspace database), owned by the note it's embedded in. The note stores only the
// board's uuid as the whiteboard node's `src`. The scene itself is loaded and saved by
// the node view (EditorWhiteboardBlock.vue), so drawing never dirties the page document,
// exactly as image bytes live outside the note JSON.
//
// Board uuids are unique across the workspace, not only within their note. A block
// copied into another note still points at the board of the note it came from, so that
// note's board is copied the first time the block loads (see loadScene).
//
// This module is deliberately free of any editor imports (beyond the JSONContent
// type) so it can back the node view and the page-level GC from one place.

// True when `src` is one of our stored board refs (a uuid). A board node always carries
// one; this just rejects empty/garbage.
export function isBoardRef(src: unknown): src is string {
  return typeof src === 'string' && src.length > 0
}

// Build a fresh board ref for a new block, just the board's uuid. Synchronous so the
// insert command can use it directly; the row is written lazily on the first saveScene
// (an untouched, never-drawn board has no row and loads as empty).
export function newBoardRef(): string {
  return crypto.randomUUID()
}

// Loads the scene of the board `ref` in the note `pageUuid`. Returns it with the ref the
// block should hold, which is `ref` unless the board belongs to another note: then it's
// copied into this one under a new ref, so that drawing here doesn't fight over the other
// note's board (the store would refuse those saves). A board that was never saved, or
// one that can't be read, opens empty and never throws, so a block never breaks its note.
export async function loadScene(ref: string, pageUuid: string): Promise<{ scene: Scene, ref: string }> {
  if (!isBoardRef(ref)) return { scene: createEmptyScene(), ref }

  try {
    const store = activeWorkspaceStore()
    const board = await store.loadBoard(ref)
    if (!board) return { scene: createEmptyScene(), ref }

    const scene = coerceScene(JSON.parse(board.scene))
    if (board.pageUuid === pageUuid || !pageUuid) return { scene, ref }

    const copy = newBoardRef()
    const saved = await store.saveBoard(pageUuid, copy, { scene: board.scene, contentVersion: board.contentVersion })
    return { scene, ref: saved ? copy : ref }
  } catch (err) {
    console.error(`[whiteboard block] couldn't load board ${ref}:`, err)
    return { scene: createEmptyScene(), ref }
  }
}

// Saves a scene as the board `ref` of the note `pageUuid`, creating its row on the first
// save. Returns false for a non-board ref, once the note is deleted (a pending save must
// not bring anything of it back), or for a board of another note. Throws when the store
// couldn't save it.
export async function saveScene(ref: string, scene: Scene, pageUuid: string): Promise<boolean> {
  if (!isBoardRef(ref)) return false
  return activeWorkspaceStore().saveBoard(pageUuid, ref, { scene: JSON.stringify(scene), contentVersion: CONTENT_VERSION })
}

// ---------------------------------------------------------------------------
// Duplicating boards
// ---------------------------------------------------------------------------
// A copied block must not share its board with the original, or the two would
// overwrite each other. So a duplicate gets a new ref and a copy of the board.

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

// A new board holding a copy of `ref`'s scene, in the page `pageUuid`. Returns its ref.
// A board that was never drawn on has no row, so its copy starts empty as well. Throws
// when the copy couldn't be saved.
export async function duplicateBoard(ref: string, pageUuid: string): Promise<string> {
  const copy = newBoardRef()
  if (!isBoardRef(ref)) return copy

  await pendingSaves.get(ref)?.()

  const store = activeWorkspaceStore()
  const board = await store.loadBoard(ref)
  if (!board) return copy
  if (!(await store.saveBoard(pageUuid, copy, { scene: board.scene, contentVersion: board.contentVersion }))) {
    throw new Error(`page ${pageUuid} is gone`)
  }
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

// Garbage-collect a page's boards: delete those of `pageUuid` that `doc` no longer
// references. It runs on page load and on leave (see EditFile / useContentFile), never on
// the live edit, so undo can restore a just-deleted board within the session (its undo
// history is cleared on switch anyway). Never rejects: a board left behind is only
// collected later.
export async function pruneUnreferencedBoards(pageUuid: string, doc: JSONContent): Promise<void> {
  try {
    await activeWorkspaceStore().deleteBoardsExcept(pageUuid, [...collectBoardRefs(doc, new Set<string>())])
  } catch (err) {
    console.error(`[whiteboard block] couldn't clean up the boards of ${pageUuid}:`, err)
  }
}
