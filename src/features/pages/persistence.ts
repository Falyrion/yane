import { readTextFile, writeTextFile, readDir, remove, rename, copyFile, mkdir, exists } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { activeWorkspaceStore, settleBackgroundWrites, writeInBackground, type ContentSave, type JsonValue, type NewBoard, type PageLoad } from '@/features/storage'
import { getNotesRoot } from '@/features/workspace'
import { exportMediaFile, importMediaFile, splitMediaName, type MediaKind } from '@/features/media'
import { isTauri } from '@/shared/platform'
import { revealInExplorer } from '@/shared/reveal'
import { showDesktopOnly } from '@/shared/desktopOnly'
import { CONTENT_VERSION, META_VERSION, resolveContent, serializeMeta } from '@/features/pages/model/pageFile'
import { collectSrcRefs, replaceSrcRefs } from '@/features/pages/model/boardRefs'
import type { PageLoadResult, PageMeta } from '@/features/pages/model/pageFile'
import type { PageBanner, PageNode, PageType } from '@/features/pages/model/types'


// The notes root is user-selectable and resolved at startup (see notesRoot.ts).
// Paths are built absolute under it. plugin-fs takes an absolute path with no
// baseDir. `join` keeps separators correct across Windows/macOS/Linux. A page and
// everything it holds are in the workspace store, its media files in media/. Its folder,
// <root>/notes/<uuid>/, only holds its exports, and is made by the first one.
const pageDir = (uuid: string) => join(getNotesRoot(), 'notes', uuid)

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

// -----------------------------------------------------------------------------------------------------
// Read and write pages
// -----------------------------------------------------------------------------------------------------

// Pages deleted this session, which an export must not bring the folder back for. The
// page itself is in the workspace store, which refuses saves to a deleted page by itself.
const removedPages = new Set<string>()

// What the page tree knows of a page, which is what counts for its type, title and icon.
export type TreePage = Pick<PageNode, 'type' | 'title' | 'icon'>

// A page's meta: the type, title and icon from the tree, and its banner.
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

// Saves a page's body with its links, after any save of the page still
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
  return { status: 'ok', meta: treeMeta(page, stored.page.banner), content: content.content }
}

// The folders of a page folder copy (a template) that hold the files its content refers
// to by name, by the kind of file in them.
const FILE_FOLDERS: [MediaKind, string][] = [['image', 'images'], ['pdf', 'pdf'], ['html', 'html']]

// The kind of a media file, by its extension.
function kindOf(name: string): MediaKind {
  const ext = name.slice(name.lastIndexOf('.') + 1)
  return ext === 'pdf' ? 'pdf' : ext === 'html' ? 'html' : 'image'
}

// The folder in a page folder copy (a template) that holds its embedded boards, one
// <board uuid>.json each.
const BOARDS_FOLDER = 'boards'

// Copies the files of a page folder copy (a template) in `dir` into media/, for creating a
// page from it, and returns `meta` with its banner as a media file. Files keep their names,
// which the content refers to, so the content fits as it is, and a file already in media/
// is stored once. A file that isn't named as a media file is left out. The banner
// (`banner.<ext>`) is stored as a new image. Desktop only. Throws when a file can't be
// copied.
export async function importFolderFiles(dir: string, meta: PageMeta): Promise<PageMeta> {
  for (const [kind, folder] of FILE_FOLDERS) {
    const source = await join(dir, folder)
    if (!(await exists(source))) continue
    for (const entry of await readDir(source)) {
      if (entry.isFile && splitMediaName(entry.name)) await importMediaFile(kind, await join(source, entry.name))
    }
  }
  if (!meta.banner) return meta
  const file = await importMediaFile('image', await join(dir, meta.banner.file))
  return { ...meta, banner: { ...meta.banner, file } }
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
// content.json (its body, from the store), meta.json, the media files they use in images/,
// pdf/ and html/, the banner as `banner.<ext>`, and its embedded boards in boards/. A save
// of the page still running finishes first, so a save just made is in the copy. meta.json
// goes last, so a copy cut short doesn't look complete. The copy's meta.json takes the
// type, title and icon from `page`, the page's node in the tree. Returns the copy's meta.
// Throws when the page can't be read or copied.
export async function copyPageToFolder(uuid: string, page: TreePage, dir: string): Promise<PageMeta> {
  await settleContentSave(uuid)
  const store = activeWorkspaceStore()
  const stored = await store.loadPage(uuid)
  if (stored.status !== 'ok') throw new Error(`page ${uuid} is not in the workspace`)
  const meta = treeMeta(page, stored.page.banner)

  // Only the page's own boards: a block pasted from another note that was never drawn on
  // here still points at that note's board.
  const boards: [string, string][] = []
  for (const ref of collectSrcRefs(stored.content)) {
    if (!SAFE_NAME.test(ref)) continue
    const board = await store.loadBoard(ref)
    if (board?.pageUuid === uuid) boards.push([ref, board.scene])
  }

  await mkdir(dir, { recursive: true })
  const files = mediaNamesIn([stored.content, ...boards.map(([, scene]) => scene)])
  for (const name of files) {
    const kind = kindOf(name)
    const folder = await join(dir, FILE_FOLDERS.find(([k]) => k === kind)![1])
    await mkdir(folder, { recursive: true })
    // A file the content names that is gone shows as missing in the copy, as in the page.
    await exportMediaFile(kind, name, await join(folder, name)).catch((err) => {
      console.warn(`[page] left out ${name} from the copy of ${uuid}:`, err)
    })
  }
  if (meta.banner) {
    const file = `banner.${splitMediaName(meta.banner.file)?.ext ?? 'webp'}`
    await exportMediaFile('image', meta.banner.file, await join(dir, file))
    meta.banner = { ...meta.banner, file }
  }
  if (boards.length > 0) {
    const boardsDir = await join(dir, BOARDS_FOLDER)
    await mkdir(boardsDir, { recursive: true })
    for (const [ref, scene] of boards) await writeTextFile(await join(boardsDir, `${ref}.json`), scene)
  }
  await writeTextFile(await join(dir, 'content.json'), stored.content)
  await writeTextFile(await join(dir, 'meta.json'), serializeMeta(meta))
  return meta
}

// The media file names among the strings of JSON texts (page bodies, board scenes),
// sorted. A text that isn't JSON adds none.
function mediaNamesIn(texts: string[]): string[] {
  const names = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      if (splitMediaName(value)) names.add(value)
    } else if (Array.isArray(value)) {
      value.forEach(visit)
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(visit)
    }
  }
  for (const text of texts) {
    try {
      visit(JSON.parse(text))
    } catch {
      // Nothing to copy from it.
    }
  }
  return [...names].sort()
}

// How a page's editor was last looking at it, such as a board's camera. It's state of
// this device, kept in the workspace store apart from the body, so changing the view
// never counts as an edit. Only a convenience, so one that can't be read is null. A view
// still being saved is waited for, so a page opened again at once gets it back.
export async function readPageView(uuid: string): Promise<unknown> {
  try {
    await settleBackgroundWrites()
    return await activeWorkspaceStore().loadPageView(uuid)
  } catch {
    return null
  }
}

// Saves a page's view without waiting. `view` must be plain JSON data. The store ignores
// the view of a page that is gone.
export function writePageView(uuid: string, view: unknown): void {
  writeInBackground('the view', (store) => store.savePageView(uuid, view as JsonValue))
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

// Saves an export of a page (e.g. its Markdown) as notes/<uuid>/<fileName>, then reveals
// it in the OS file explorer. The media files it links to as ./images/<name> or
// ./pdf/<name> are copied next to it, so the links work. Replaces an earlier export of the
// same name. Throws when the file couldn't be written; a file that can't be copied is
// left out, and revealing it is best-effort. Returns false outside Tauri, or for a page
// deleted this session.
// The links of an export to its files (see markdownExport.ts).
const EXPORT_LINK = /\.\/(images|pdf)\/([0-9a-f-]+\.[a-z0-9]+)/g

export async function savePageExport(uuid: string, fileName: string, text: string): Promise<boolean> {
  if (!isTauri() || removedPages.has(uuid)) return false

  const dir = await pageDir(uuid)
  await mkdir(dir, { recursive: true })
  for (const [, folder, name] of text.matchAll(EXPORT_LINK)) {
    if (!splitMediaName(name)) continue
    try {
      await mkdir(await join(dir, folder), { recursive: true })
      await exportMediaFile(folder === 'pdf' ? 'pdf' : 'image', name, await join(dir, folder, name))
    } catch (err) {
      console.warn(`[export] left out ${name} from the export of ${uuid}:`, err)
    }
  }
  const path = await join(dir, fileName)
  await atomicWrite(path, text)

  try {
    await revealInExplorer(path)
  } catch {
    // Saved all the same; the OS just wouldn't show it.
  }
  return true
}

// Deletes a page's folder (its exports) by uuid. From this call on no export of the page
// goes through. A missing folder is treated as success (nothing to delete) so callers can
// delete a tree without worrying about it.
export async function removePageFromDisk(uuid: string): Promise<boolean> {
  removedPages.add(uuid)
  if (!isTauri()) return true

  try {
    await remove(await pageDir(uuid), { recursive: true })
  } catch {
    // Already gone (or never created), nothing to do.
  }
  return true
}
