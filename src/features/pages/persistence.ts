import { readTextFile, writeTextFile, readDir, remove, rename, copyFile, mkdir, exists } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { getNotesRoot, WORKSPACE_DIRNAME } from '@/features/workspace'
import { isTauri } from '@/shared/platform'
import { revealInExplorer } from '@/shared/reveal'
import { showDesktopOnly } from '@/shared/desktopOnly'
import { createMeta, parseMeta, resolveContent, resolveMeta, serializeMeta } from '@/features/pages/model/pageFile'
import { parseGraph, serializeGraph } from '@/features/pages/model/pageLinks'
import type { PageFileRead, PageLoadResult, PageMeta } from '@/features/pages/model/pageFile'
import type { PageLinks } from '@/features/pages/model/pageLinks'
import type { NotesIndex, PageType } from '@/features/pages/model/types'


// The notes root is user-selectable and resolved at startup (see notesRoot.ts).
// Paths are built absolute under it. plugin-fs takes an absolute path with no
// baseDir. `join` keeps separators correct across Windows/macOS/Linux. The app's own
// files live in <root>/.yane/, the pages in <root>/notes/.
const indexPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'index.json')
const indexBakPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'index.json.bak')
const recentsPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'recents.json')
const favouritesPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'favourites.json')
const tabsPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'tabs.json')
const graphPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'graph.json')
const pageDir = (uuid: string) => join(getNotesRoot(), 'notes', uuid)
const metaPath = (uuid: string) => join(getNotesRoot(), 'notes', uuid, 'meta.json')
const contentPath = (uuid: string) => join(getNotesRoot(), 'notes', uuid, 'content.json')
const viewPath = (uuid: string) => join(getNotesRoot(), 'notes', uuid, 'view.json')

// -----------------------------------------------------------------------------------------------------
// Atomic writes
// -----------------------------------------------------------------------------------------------------

// The latest write queued for each path. Writes to the same path run one at a
// time, since two running together would share (and fight over) one temp file.
const writeQueues = new Map<string, Promise<void>>()

// Writes `text` to `path` durably: stage to <path>.tmp, then atomically rename it
// into place. A crash leaves at worst a stray temp file (overwritten next time)
// with the previous file intact, never a half-written one.
function atomicWrite(path: string, text: string): Promise<void> {
  const write = async () => {
    const tmp = `${path}.tmp`
    await writeTextFile(tmp, text)
    await rename(tmp, path)
  }

  const queued = (writeQueues.get(path) ?? Promise.resolve()).then(write, write)
  writeQueues.set(path, queued)
  const clear = () => {
    if (writeQueues.get(path) === queued) writeQueues.delete(path)
  }
  queued.then(clear, clear)
  return queued
}

// Resolves once every write already queued for `path` has finished, either way.
async function settleWrites(path: string): Promise<void> {
  await writeQueues.get(path)?.catch(() => {})
}

// -----------------------------------------------------------------------------------------------------
// Read and write index.json
// -----------------------------------------------------------------------------------------------------

// Reads and parses index.json (the page tree). Returns null outside Tauri (no
// filesystem), leaving callers to treat the tree as empty. The index is the
// single source of truth for structure, so a missing/corrupt index.json falls
// back to the last-known-good backup (index.json.bak) before giving up.
export async function readIndex(): Promise<NotesIndex | null> {
  if (!isTauri()) return null

  try {
    return JSON.parse(await readTextFile(await indexPath())) as NotesIndex
  } catch {
    // Primary index missing or unparseable, try the backup.
    try {
      return JSON.parse(await readTextFile(await indexBakPath())) as NotesIndex
    } catch {
      return null
    }
  }
}

// Writes the whole page tree back to index.json. Returns false outside Tauri.
// The single persistence point for tree edits (add/move/delete/meta all land
// here). Backs up the current index to index.json.bak (best effort) as a
// last-known-good fallback, then replaces it atomically.
export async function writeIndex(index: NotesIndex): Promise<boolean> {
  if (!isTauri()) return false

  const main = await indexPath()

  try {
    await copyFile(main, await indexBakPath())
  } catch {
    // No current index to back up yet (first write), nothing to do.
  }
  await atomicWrite(main, JSON.stringify(index, null, 2))
  return true
}

// -----------------------------------------------------------------------------------------------------
// Read and write recents.json
// -----------------------------------------------------------------------------------------------------

// Reads recents.json (the per-workspace list of recently opened page uuids,
// most-recent-first). Returns null outside Tauri, or when the file is missing
// (first run) / unparseable, so callers fall back to an empty list. The stored
// shape is { recents: [...] }; anything else yields an empty list.
export async function readRecents(): Promise<string[] | null> {
  if (!isTauri()) return null

  try {
    const parsed = JSON.parse(await readTextFile(await recentsPath())) as { recents?: unknown }
    const list = parsed?.recents
    return Array.isArray(list) ? list.filter((u): u is string => typeof u === 'string') : []
  } catch {
    // Missing (first run) or unreadable/corrupt, let the caller use an empty list.
    return null
  }
}

// Writes the whole recents list back to recents.json (pretty-printed). Returns
// false outside Tauri. The single persistence point for the recents history.
export async function writeRecents(recents: string[]): Promise<boolean> {
  if (!isTauri()) return false

  await writeTextFile(await recentsPath(), JSON.stringify({ recents }, null, 2))
  return true
}

// -----------------------------------------------------------------------------------------------------
// Read and write favourites.json
// -----------------------------------------------------------------------------------------------------

// Reads favourites.json (the per-workspace list of favourite page uuids, in the order
// they were added). Returns null outside Tauri, or when the file is missing or can't
// be parsed, so callers fall back to an empty list. The stored shape is
// { favourites: [...] }; anything else yields an empty list.
export async function readFavourites(): Promise<string[] | null> {
  if (!isTauri()) return null

  try {
    const parsed = JSON.parse(await readTextFile(await favouritesPath())) as { favourites?: unknown }
    const list = parsed?.favourites
    return Array.isArray(list) ? list.filter((u): u is string => typeof u === 'string') : []
  } catch {
    return null
  }
}

// Writes the whole list back to favourites.json. Returns false outside Tauri.
export async function writeFavourites(favourites: string[]): Promise<boolean> {
  if (!isTauri()) return false

  await atomicWrite(await favouritesPath(), JSON.stringify({ favourites }, null, 2))
  return true
}

// -----------------------------------------------------------------------------------------------------
// Read and write tabs.json
// -----------------------------------------------------------------------------------------------------

// The open tabs: the route each one shows, in order, and which one is active.
export interface SavedTabs {
  tabs: string[]
  active: number
}

// Reads tabs.json. Returns null outside Tauri, or when the file is missing or isn't a
// list of tabs, so callers start with a single one.
export async function readTabs(): Promise<SavedTabs | null> {
  if (!isTauri()) return null

  try {
    const parsed = JSON.parse(await readTextFile(await tabsPath())) as { tabs?: unknown, active?: unknown }
    const { tabs, active } = parsed ?? {}
    if (!Array.isArray(tabs) || !tabs.every((path) => typeof path === 'string' && path.startsWith('/'))) return null
    return { tabs, active: typeof active === 'number' ? active : 0 }
  } catch {
    return null
  }
}

// Writes the open tabs back to tabs.json. Returns false outside Tauri.
export async function writeTabs(tabs: SavedTabs): Promise<boolean> {
  if (!isTauri()) return false

  await atomicWrite(await tabsPath(), JSON.stringify(tabs, null, 2))
  return true
}

// -----------------------------------------------------------------------------------------------------
// Read and write graph.json
// -----------------------------------------------------------------------------------------------------

// Reads graph.json (which pages reference which). Returns null outside Tauri, or when
// the file is missing or isn't one this build can read, so callers start with no links.
export async function readGraph(): Promise<PageLinks | null> {
  if (!isTauri()) return null

  try {
    return parseGraph(await readTextFile(await graphPath()))
  } catch {
    return null
  }
}

// Writes all links back to graph.json. Returns false outside Tauri.
export async function writeGraph(links: PageLinks): Promise<boolean> {
  if (!isTauri()) return false

  await atomicWrite(await graphPath(), serializeGraph(links))
  return true
}

// -----------------------------------------------------------------------------------------------------
// Read and write pages
// -----------------------------------------------------------------------------------------------------

// Pages deleted this session. A page being deleted can still have a save pending
// (autosave flushes when the editor unmounts), which must not recreate its folder.
const removedPages = new Set<string>()

export function isPageRemoved(uuid: string): boolean {
  return removedPages.has(uuid)
}

// Outside Tauri (the browser demo) there is no filesystem. Pages are kept here
// instead, as the text of their meta.json and content.json, so a page shows what
// was saved into it until the tab is reloaded. Other page files (view.json,
// exports, assets) aren't kept.
const memoryPages = new Map<string, { meta: string, content: string }>()

// Replaces one file of a page kept in memory. False for a page that isn't there or
// was deleted, as for a page folder on disk.
function writeMemoryPage(uuid: string, file: 'meta' | 'content', text: string): boolean {
  const page = memoryPages.get(uuid)
  if (!page || removedPages.has(uuid)) return false
  page[file] = text
  return true
}

// Reads one page file, telling a file that isn't there from one that may be there
// but couldn't be read (e.g. locked by another program).
async function readPageFile(path: string): Promise<PageFileRead> {
  try {
    return { kind: 'ok', text: await readTextFile(path) }
  } catch {
    try {
      return { kind: (await exists(path)) ? 'unreadable' : 'missing' }
    } catch {
      return { kind: 'unreadable' }
    }
  }
}

// Loads a page for the editor of `expectedType`. The only way to open a page, so
// its checks can't be skipped: anything but 'ok' means the caller must not save
// over the page or clean up its assets. The body is only read once the meta has
// passed. A save still running from the editor that just closed is waited for, so
// reopening a page straight away can't read what it held before that save. Outside
// Tauri the page comes from memory (see memoryPages), with the same checks; a page
// that isn't there opens fresh with `emptyContent`.
export async function loadPage(
  uuid: string,
  expectedType: PageType,
  options: { emptyContent: string, isValidContent: (parsed: unknown) => boolean },
): Promise<PageLoadResult> {
  if (!isTauri()) {
    const page = memoryPages.get(uuid)
    if (!page) return { status: 'ok', meta: createMeta(expectedType), content: options.emptyContent }

    const meta = resolveMeta({ kind: 'ok', text: page.meta }, expectedType)
    if (meta.status !== 'ok') return meta
    const content = resolveContent({ kind: 'ok', text: page.content }, options.isValidContent)
    if (content.status !== 'ok') return content
    return { status: 'ok', meta: meta.meta, content: content.content }
  }

  const metaFile = await metaPath(uuid)
  await settleWrites(metaFile)
  const meta = resolveMeta(await readPageFile(metaFile), expectedType)
  if (meta.status !== 'ok') return meta

  const contentFile = await contentPath(uuid)
  await settleWrites(contentFile)
  const content = resolveContent(await readPageFile(contentFile), options.isValidContent)
  if (content.status !== 'ok') return content

  return { status: 'ok', meta: meta.meta, content: content.content }
}

// Creates a new page's folder with both of its files. meta.json is written last,
// so a crash midway leaves a folder that reads as missing rather than as a page
// with no body. Outside Tauri the page is kept in memory instead.
//
// `filesFrom` is a folder laid out like a page's, whose files the content and the
// banner refer to. They're copied along.
export async function createPageOnDisk(uuid: string, meta: PageMeta, content: string, filesFrom?: string): Promise<boolean> {
  if (!isTauri()) {
    memoryPages.set(uuid, { meta: serializeMeta(meta), content })
    return true
  }

  const dir = await pageDir(uuid)
  await mkdir(dir, { recursive: true })
  if (filesFrom) await copyPageFiles(filesFrom, dir, meta)
  await atomicWrite(await contentPath(uuid), content)
  await atomicWrite(await metaPath(uuid), serializeMeta(meta))
  return true
}

// The folders in a page's folder holding the files its content refers to by name.
const ASSET_FOLDERS = ['images', 'pdf', 'html', 'boards']

// Copies the files a page's content and banner refer to from one page folder to another.
// Their names stay the same, so the content fits both. Anything else in the folder
// (view.json, exports) stays behind.
async function copyPageFiles(from: string, to: string, meta: PageMeta): Promise<void> {
  if (meta.banner) await copyFile(await join(from, meta.banner.file), await join(to, meta.banner.file))

  for (const folder of ASSET_FOLDERS) {
    const source = await join(from, folder)
    if (!(await exists(source))) continue

    const target = await join(to, folder)
    await mkdir(target, { recursive: true })
    for (const entry of await readDir(source)) {
      if (entry.isFile) await copyFile(await join(source, entry.name), await join(target, entry.name))
    }
  }
}

// Copies page `uuid` as it is on disk into the folder `dir`: content.json, meta.json and
// the files they refer to (laid out the same, so the copy reads as a page folder, e.g.
// as a template). Writes already queued for the page finish first, so a save just made
// is in the copy. meta.json goes last, so a copy cut short doesn't look complete.
// Returns the page's meta. Throws when the page can't be read or copied.
export async function copyPageToFolder(uuid: string, dir: string): Promise<PageMeta> {
  const metaFile = await metaPath(uuid)
  const contentFile = await contentPath(uuid)
  await settleWrites(metaFile)
  await settleWrites(contentFile)

  const metaText = await readTextFile(metaFile)
  const meta = parseMeta(metaText)
  if (!meta) throw new Error('meta.json is damaged')
  const content = await readTextFile(contentFile)

  await mkdir(dir, { recursive: true })
  await copyPageFiles(await pageDir(uuid), dir, meta)
  await writeTextFile(await join(dir, 'content.json'), content)
  await writeTextFile(await join(dir, 'meta.json'), metaText)
  return meta
}

// Writes a page's body. Returns false once the page is deleted. The folder is never
// created here: createPageOnDisk made it, and a page whose folder has gone must not
// come back. The deleted check runs right before queueing, so a delete either stops
// this write or sees it queued and waits for it. Outside Tauri it goes to memory.
export async function writePageContent(uuid: string, content: string): Promise<boolean> {
  if (!isTauri()) return writeMemoryPage(uuid, 'content', content)

  const path = await contentPath(uuid)
  if (removedPages.has(uuid)) return false

  await atomicWrite(path, content)
  return true
}

// Writes a page's meta. Same rules as writePageContent.
export async function writePageMeta(uuid: string, meta: PageMeta): Promise<boolean> {
  if (!isTauri()) return writeMemoryPage(uuid, 'meta', serializeMeta(meta))

  const path = await metaPath(uuid)
  if (removedPages.has(uuid)) return false

  await atomicWrite(path, serializeMeta(meta))
  return true
}

// A page's view.json: how its editor was last looking at it, such as a board's
// camera. Kept apart from content.json, so changing the view never counts as an
// edit. It's only a convenience, so a missing or broken one reads as null.
export async function readPageView(uuid: string): Promise<unknown> {
  if (!isTauri()) return null

  try {
    const path = await viewPath(uuid)
    await settleWrites(path)
    return JSON.parse(await readTextFile(path))
  } catch {
    return null
  }
}

// Writes a page's view. Same rules as writePageContent.
export async function writePageView(uuid: string, view: unknown): Promise<boolean> {
  if (!isTauri()) return false

  const path = await viewPath(uuid)
  if (removedPages.has(uuid)) return false

  await atomicWrite(path, JSON.stringify(view))
  return true
}

// Reveals a page's folder (notes/<uuid>/) in the OS file explorer, selecting its
// content.json, or the folder itself if that file is gone. Outside Tauri it only says
// that this is a desktop app feature (see shared/desktopOnly.ts).
// Best-effort: Any failure (path gone, OS refusal) is swallowed so the menu
// action never throws. See revealInExplorer for how it's shown.
export async function revealPageInExplorer(uuid: string): Promise<void> {
  if (!isTauri()) {
    showDesktopOnly()
    return
  }

  try {
    const content = await contentPath(uuid)
    const target = (await exists(content)) ? content : await pageDir(uuid)
    if (!(await exists(target))) return

    await revealInExplorer(target)
  } catch {
    // Best-effort: Ignore if the path is gone or the OS refuses to reveal it.
  }
}

// Saves an export of a page (e.g. its Markdown) as notes/<uuid>/<fileName>, next to
// the files it may link to, such as images/, then reveals it in the OS file explorer.
// Replaces an earlier export of the same name. Throws when the file couldn't be
// written; revealing it is best-effort. Returns false outside Tauri, or for a page
// deleted this session.
export async function savePageExport(uuid: string, fileName: string, text: string): Promise<boolean> {
  if (!isTauri() || removedPages.has(uuid)) return false

  const path = await join(await pageDir(uuid), fileName)
  await atomicWrite(path, text)

  try {
    await revealInExplorer(path)
  } catch {
    // Saved all the same; the OS just wouldn't show it.
  }
  return true
}

// Deletes a page's whole folder by uuid (its files and every asset it holds), after
// any write already running has finished so it can't leave files behind. From this
// call on no further page writes go through. Outside Tauri it's dropped from
// memory. A missing folder is treated as success (nothing to delete) so callers
// can delete a tree without worrying about it.
export async function removePageFromDisk(uuid: string): Promise<boolean> {
  removedPages.add(uuid)
  if (!isTauri()) {
    memoryPages.delete(uuid)
    return true
  }

  await settleWrites(await contentPath(uuid))
  await settleWrites(await metaPath(uuid))
  await settleWrites(await viewPath(uuid))

  try {
    await remove(await pageDir(uuid), { recursive: true })
  } catch {
    // Already gone (or never created), nothing to do.
  }
  return true
}
