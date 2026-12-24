// -----------------------------------------------------------------------
// Page bundles
//
// A page bundle is a folder holding one page, laid out so it can be read without the app:
//
//   meta.json            { version, type, title, icon?, banner? }, the banner by its
//                        media file name
//   content.json         the page's body, as the workspace store keeps it
//   boards/<uuid>.json   the whiteboards embedded in a note, if any
//   images/, pdf/, html/ the media files the page uses, named as in the workspace's media/
//
// The workspace's own templates are bundles (see the templates feature). A page made from
// a bundle refers to its media files by the same names, so a file is copied into the
// workspace only when it isn't there yet, and pages made from one bundle share its files.
// Embedded boards get new uuids every time instead, since two blocks sharing one board
// would overwrite each other.
//
// Users edit bundles by hand, so nothing read from one is taken as valid. Desktop only:
// the browser demo has no folders.
// -----------------------------------------------------------------------

import { readTextFile, writeTextFile, readDir, mkdir, exists } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { activeWorkspaceStore, splitMediaName, MEDIA_KINDS, type MediaKind, type NewBoard } from '@/features/storage'
import { exportMediaFile, importMediaFile, mediaFolder } from '@/features/media'
import { CONTENT_VERSION, parseMeta, serializeMeta, type PageMeta } from '@/features/pages/model/pageFile'
import { collectSrcRefs, replaceSrcRefs } from '@/features/pages/model/boardRefs'
import { settleContentSave, treeMeta, type TreePage } from '@/features/pages/persistence/pageContent'
import type { PageType } from '@/features/pages/model/types'

const META_FILE = 'meta.json'
const CONTENT_FILE = 'content.json'
const BOARDS_FOLDER = 'boards'

// A board ref taken from a body, which may have been edited by hand, before it's joined
// into a path. Uuids pass.
const SAFE_NAME = /^[A-Za-z0-9-]{1,64}$/

// The folder in a bundle that holds media files of `kind`, named as in the workspace's media/.
function mediaDir(dir: string, kind: MediaKind): Promise<string> {
  return join(dir, mediaFolder(kind))
}

// The kind of a media file, by its extension.
function kindOf(name: string): MediaKind {
  const ext = name.slice(name.lastIndexOf('.') + 1)
  return ext === 'pdf' ? 'pdf' : ext === 'html' ? 'html' : 'image'
}

// -----------------------------------------------------------------------
// Reading
// -----------------------------------------------------------------------

// A bundle as listing it needs: its meta, and its body, read only when a page is made.
export interface PageBundle {
  meta: PageMeta
  // Reads the serialized body. Throws when it can't be read, isn't JSON or isn't the body
  // of a page of the bundle's type.
  loadContent: () => Promise<string>
}

// The bundle in `dir`. Throws when it isn't one: meta.json is missing or damaged, or
// content.json is missing. A banner whose image the bundle doesn't hold is dropped, so it
// can't show as broken on every page made from it.
export async function readBundle(dir: string): Promise<PageBundle> {
  const meta = parseMeta(await readTextFile(await join(dir, META_FILE)))
  if (!meta) throw new Error(`${META_FILE} is damaged`)

  const contentFile = await join(dir, CONTENT_FILE)
  if (!(await exists(contentFile))) throw new Error(`${CONTENT_FILE} is missing`)

  if (meta.banner && !(await exists(await join(await mediaDir(dir, 'image'), meta.banner.file)))) delete meta.banner

  return {
    meta,
    loadContent: async () => {
      const content = await readTextFile(contentFile)
      if (!isBodyOf(meta.type, JSON.parse(content))) throw new Error(`${CONTENT_FILE} is not a ${meta.type}`)
      return content
    },
  }
}

// Whether a parsed body looks like the body of a page of this type, so a mix-up doesn't
// add a page that can't be opened. The editors do the full check on opening.
function isBodyOf(type: PageType, body: unknown): boolean {
  if (!body || typeof body !== 'object') return false
  const { type: root, items } = body as Record<string, unknown>
  return type === 'note' ? root === 'doc' : Array.isArray(items)
}

// What a new page made from the bundle in `dir` needs beyond its meta, given its body
// `content` (see readBundle): the bundle's media files are copied into the workspace and
// registered, each under its own name and only when the workspace doesn't have it yet, and
// its embedded boards come along under new uuids, with the body pointing at them. A file
// not named as a media file is left out. A board whose file is missing or can't be read is
// left out too, and its block opens empty, as a board that was never drawn on does. Throws
// when a file can't be copied or `content` isn't JSON.
export async function importBundle(dir: string, content: string): Promise<{ content: string, boards: NewBoard[] }> {
  for (const kind of MEDIA_KINDS) {
    const source = await mediaDir(dir, kind)
    if (!(await exists(source))) continue
    for (const entry of await readDir(source)) {
      if (entry.isFile && splitMediaName(entry.name)) await importMediaFile(kind, await join(source, entry.name))
    }
  }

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

// -----------------------------------------------------------------------
// Writing
// -----------------------------------------------------------------------

// Writes page `uuid` as a bundle into the folder `dir`: its body, its own embedded boards,
// the media files the body, the boards and the banner use, and meta.json with the type,
// title and icon from `page`, the page's node in the tree. A save of the page still
// running finishes first, so a save just made is in the bundle. meta.json goes last, so a
// bundle cut short doesn't look complete. A media file that is gone is left out (and a
// banner whose image is gone with it). Returns the bundle's meta. Throws when the page
// can't be read or the bundle written.
export async function writePageBundle(uuid: string, page: TreePage, dir: string): Promise<PageMeta> {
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
  if (meta.banner) files.add(meta.banner.file)
  const missing = new Set<string>()
  for (const name of [...files].sort()) {
    const kind = kindOf(name)
    const folder = await mediaDir(dir, kind)
    await mkdir(folder, { recursive: true })
    try {
      await exportMediaFile(kind, name, await join(folder, name))
    } catch (err) {
      console.warn(`[bundle] left out ${name} from the bundle of ${uuid}:`, err)
      missing.add(name)
    }
  }
  if (meta.banner && missing.has(meta.banner.file)) delete meta.banner

  if (boards.length > 0) {
    const boardsDir = await join(dir, BOARDS_FOLDER)
    await mkdir(boardsDir, { recursive: true })
    for (const [ref, scene] of boards) await writeTextFile(await join(boardsDir, `${ref}.json`), scene)
  }
  await writeTextFile(await join(dir, CONTENT_FILE), stored.content)
  await writeTextFile(await join(dir, META_FILE), serializeMeta(meta))
  return meta
}

// The media file names among the strings of JSON texts (page bodies, board scenes). A
// text that isn't JSON adds none.
function mediaNamesIn(texts: string[]): Set<string> {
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
  return names
}
