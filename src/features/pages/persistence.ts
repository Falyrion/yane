import { readTextFile, writeTextFile, readDir, remove, rename, copyFile, mkdir, exists } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { activeWorkspaceStore, type ContentSave, type NewBoard, type PageLoad } from '@/features/storage'
import { getNotesRoot, WORKSPACE_DIRNAME } from '@/features/workspace'
import { isTauri } from '@/shared/platform'
import { revealInExplorer } from '@/shared/reveal'
import { showDesktopOnly } from '@/shared/desktopOnly'
import { CONTENT_VERSION, META_VERSION, parseMeta, resolveContent, serializeMeta } from '@/features/pages/model/pageFile'
import { collectSrcRefs, replaceSrcRefs } from '@/features/pages/model/boardRefs'
import type { PageLoadResult, PageMeta } from '@/features/pages/model/pageFile'
import type { PageBanner, PageNode, PageType } from '@/features/pages/model/types'


// The notes root is user-selectable and resolved at startup (see notesRoot.ts).
// Paths are built absolute under it. plugin-fs takes an absolute path with no
// baseDir. `join` keeps separators correct across Windows/macOS/Linux. The app's own
// files live in <root>/.yane/. A page's body is in the workspace store; its folder,
// <root>/notes/<uuid>/, holds its meta.json (for the banner) and its media files.
const recentsPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'recents.json')
const favouritesPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'favourites.json')
const tabsPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'tabs.json')
const pageDir = (uuid: string) => join(getNotesRoot(), 'notes', uuid)
const metaPath = (uuid: string) => join(getNotesRoot(), 'notes', uuid, 'meta.json')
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
// Read and write pages
// -----------------------------------------------------------------------------------------------------

// Pages deleted this session. A page being deleted can still have a write pending to its
// folder (its meta.json, its view), which must not recreate the folder. Its body is in the
// workspace store, which refuses saves to a deleted page by itself.
const removedPages = new Set<string>()

// Outside Tauri (the browser demo) there are no page folders, so meta.json can't hold a
// banner. Banners are kept here instead, until the tab is reloaded.
const memoryBanners = new Map<string, PageBanner>()

// What the page tree knows of a page, which is what counts for its type, title and icon.
export type TreePage = Pick<PageNode, 'type' | 'title' | 'icon'>

// A page's meta: the type, title and icon from the tree, and the banner meta.json names.
function treeMeta(page: TreePage, banner: PageBanner | null): PageMeta {
  return {
    version: META_VERSION,
    type: page.type,
    title: page.title,
    ...(page.icon ? { icon: page.icon } : {}),
    ...(banner ? { banner } : {}),
  }
}

// A board or file name taken from a page body, which may have been edited by hand, before
// it's joined into a path. Uuids pass.
const SAFE_NAME = /^[A-Za-z0-9-]{1,64}$/

// The save of each page's body that is still running. Saves of one page run one at a time,
// so they reach the store in the order they were made, and opening a page waits for its
// save (see loadPage).
const contentSaves = new Map<string, Promise<boolean>>()

async function settleContentSave(uuid: string): Promise<void> {
  await contentSaves.get(uuid)?.catch(() => {})
}

// Saves a page's body with its links and media refs, after any save of the page still
// running. Resolves to false once the page is gone: the store never brings a page back.
export function savePageContent(uuid: string, save: ContentSave): Promise<boolean> {
  // Taken now: by the time an earlier save is done, the workspace may have switched.
  const store = activeWorkspaceStore()
  const saving = settleContentSave(uuid).then(() => store.savePageContent(uuid, save))
  contentSaves.set(uuid, saving)
  const clear = () => {
    if (contentSaves.get(uuid) === saving) contentSaves.delete(uuid)
  }
  saving.then(clear, clear)
  return saving
}

// Loads page `uuid` for the editor of `expectedType`. `page` is its node in the tree, null
// when the tree has no such page. The only way to open a page, so its checks can't be
// skipped: anything but 'ok' means the caller must not save over the page or clean up its
// assets. A save still running from the editor that just closed is waited for, so
// reopening a page straight away can't read what it held before that save.
export async function loadPage(
  uuid: string,
  page: TreePage | null,
  expectedType: PageType,
  options: { isValidContent: (parsed: unknown) => boolean },
): Promise<PageLoadResult> {
  if (!page) return { status: 'missing' }
  if (page.type !== expectedType) return { status: 'wrong-type' }

  await settleContentSave(uuid)
  let stored: PageLoad
  try {
    stored = await activeWorkspaceStore().loadPage(uuid)
  } catch (err) {
    console.error(`[page] couldn't read ${uuid}:`, err)
    return { status: 'unreadable' }
  }
  if (stored.status !== 'ok') return { status: 'missing' }
  if (stored.page.type !== expectedType) return { status: 'wrong-type' }

  const content = resolveContent(stored.content, options.isValidContent)
  if (content.status !== 'ok') return content
  return { status: 'ok', meta: treeMeta(page, await readPageBanner(uuid)), content: content.content }
}

// Creates a new page's folder with its meta.json, which holds the banner. The page itself
// (its body and place in the tree) goes into the workspace store. Outside Tauri only the
// banner is kept, in memory.
//
// `filesFrom` is a folder laid out like a page's, whose files the content and the
// banner refer to. They're copied along; its embedded boards are read by readFolderBoards.
export async function createPageOnDisk(uuid: string, meta: PageMeta, filesFrom?: string): Promise<boolean> {
  if (!isTauri()) {
    if (meta.banner) memoryBanners.set(uuid, meta.banner)
    return true
  }

  const dir = await pageDir(uuid)
  await mkdir(dir, { recursive: true })
  if (filesFrom) await copyPageFiles(filesFrom, dir, meta)
  await atomicWrite(await metaPath(uuid), serializeMeta(meta))
  return true
}

// The folders in a page's folder holding the files its content refers to by name.
const ASSET_FOLDERS = ['images', 'pdf', 'html']

// The folder in a page folder copy (a template) that holds its embedded boards, one
// <board uuid>.json each.
const BOARDS_FOLDER = 'boards'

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

// The embedded boards of a page folder copy (a template) in `dir`, for creating a page from
// it: those `content` refers to, each under a new uuid, since a board's uuid is unique in the
// workspace and the same template may be used twice. Returns them with `content` pointing at
// the new uuids. A board whose file is missing or can't be read is left out, and its block
// opens empty, as a board that was never drawn on does. Throws when `content` isn't JSON.
export async function readFolderBoards(dir: string, content: string): Promise<{ content: string, boards: NewBoard[] }> {
  const renamed = new Map<string, string>()
  const boards: NewBoard[] = []
  for (const ref of collectSrcRefs(content)) {
    if (!SAFE_NAME.test(ref)) continue
    let scene: string
    try {
      scene = await readTextFile(await join(dir, BOARDS_FOLDER, `${ref}.json`))
    } catch {
      continue
    }
    const uuid = crypto.randomUUID()
    renamed.set(ref, uuid)
    boards.push({ uuid, scene, contentVersion: CONTENT_VERSION })
  }
  return { content: renamed.size > 0 ? replaceSrcRefs(content, renamed) : content, boards }
}

// Copies page `uuid` into the folder `dir`, laid out as a page folder, e.g. as a template:
// content.json (its body, from the store), meta.json, the files they refer to, and its
// embedded boards in boards/. A save of the page still running finishes first, so a save
// just made is in the copy. meta.json goes last, so a copy cut short doesn't look complete.
// The copy's meta.json takes the type, title and icon from `page`, the page's node in the
// tree. Returns the copy's meta. Throws when the page can't be read or copied.
export async function copyPageToFolder(uuid: string, page: TreePage, dir: string): Promise<PageMeta> {
  await settleContentSave(uuid)
  const store = activeWorkspaceStore()
  const stored = await store.loadPage(uuid)
  if (stored.status !== 'ok') throw new Error(`page ${uuid} is not in the workspace`)
  const meta = treeMeta(page, await readPageBanner(uuid))

  // Only the page's own boards: a block pasted from another note that was never drawn on
  // here still points at that note's board.
  const boards: [string, string][] = []
  for (const ref of collectSrcRefs(stored.content)) {
    if (!SAFE_NAME.test(ref)) continue
    const board = await store.loadBoard(ref)
    if (board?.pageUuid === uuid) boards.push([ref, board.scene])
  }

  await mkdir(dir, { recursive: true })
  await copyPageFiles(await pageDir(uuid), dir, meta)
  if (boards.length > 0) {
    const boardsDir = await join(dir, BOARDS_FOLDER)
    await mkdir(boardsDir, { recursive: true })
    for (const [ref, scene] of boards) await writeTextFile(await join(boardsDir, `${ref}.json`), scene)
  }
  await writeTextFile(await join(dir, 'content.json'), stored.content)
  await writeTextFile(await join(dir, 'meta.json'), serializeMeta(meta))
  return meta
}

// Writes a page's meta.json, which holds its banner. Returns false once the page is
// deleted. The folder is never created here: createPageOnDisk made it, and a page whose
// folder has gone must not come back. The deleted check runs right before queueing, so a
// delete either stops this write or sees it queued and waits for it. Outside Tauri the
// banner goes to memory.
export async function writePageMeta(uuid: string, meta: PageMeta): Promise<boolean> {
  if (removedPages.has(uuid)) return false
  if (!isTauri()) {
    if (meta.banner) memoryBanners.set(uuid, meta.banner)
    else memoryBanners.delete(uuid)
    return true
  }

  const path = await metaPath(uuid)
  if (removedPages.has(uuid)) return false

  await atomicWrite(path, serializeMeta(meta))
  return true
}

// A page's banner, as its meta.json names it. Null when it has none, or when meta.json
// can't be read: a banner is only decoration, so it never keeps a page from opening.
// A write of meta.json still running is waited for, so a banner just set is read back.
export async function readPageBanner(uuid: string): Promise<PageBanner | null> {
  if (!isTauri()) return memoryBanners.get(uuid) ?? null

  try {
    const path = await metaPath(uuid)
    await settleWrites(path)
    return parseMeta(await readTextFile(path))?.banner ?? null
  } catch {
    return null
  }
}

// A page's view.json: how its editor was last looking at it, such as a board's
// camera. Kept apart from the body, so changing the view never counts as an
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

// Writes a page's view. Same rules as writePageMeta.
export async function writePageView(uuid: string, view: unknown): Promise<boolean> {
  if (!isTauri()) return false

  const path = await viewPath(uuid)
  if (removedPages.has(uuid)) return false

  await atomicWrite(path, JSON.stringify(view))
  return true
}

// Reveals a page's folder (notes/<uuid>/) in the OS file explorer, selected in the notes
// folder. Outside Tauri it only says
// that this is a desktop app feature (see shared/desktopOnly.ts).
// Best-effort: Any failure (path gone, OS refusal) is swallowed so the menu
// action never throws. See revealInExplorer for how it's shown.
export async function revealPageInExplorer(uuid: string): Promise<void> {
  if (!isTauri()) {
    showDesktopOnly()
    return
  }

  try {
    const target = await pageDir(uuid)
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
// call on no further page writes go through. Outside Tauri its banner is dropped
// from memory. A missing folder is treated as success (nothing to delete) so callers
// can delete a tree without worrying about it.
export async function removePageFromDisk(uuid: string): Promise<boolean> {
  removedPages.add(uuid)
  if (!isTauri()) {
    memoryBanners.delete(uuid)
    return true
  }

  await settleWrites(await metaPath(uuid))
  await settleWrites(await viewPath(uuid))

  try {
    await remove(await pageDir(uuid), { recursive: true })
  } catch {
    // Already gone (or never created), nothing to do.
  }
  return true
}
