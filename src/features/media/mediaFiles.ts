import { copyFile, exists, mkdir, remove, rename, writeFile } from '@tauri-apps/plugin-fs'
import { convertFileSrc } from '@tauri-apps/api/core'
import { join } from '@tauri-apps/api/path'
import { activeWorkspaceStore, type MediaKind } from '@/features/storage'
import { getNotesRoot } from '@/features/workspace'
import { isTauri } from '@/shared/platform'

// Where media files live: in the workspace's media/ folder, one folder per kind,
//   <root>/media/images/<uuid>.<ext>   images of notes and whiteboards, and banners
//   <root>/media/pdf/<uuid>.pdf
//   <root>/media/html/<uuid>.html      the files of HTML blocks
//
// A page refers to a file by its name alone, `<uuid>.<ext>`, so it can be shown from any
// page: pasted into another note it still works. A file is written here, then registered
// with the workspace store, which works out which pages use it from their content and
// deletes it once none has for a while (see media.rs). So nothing here deletes a file.
//
// The browser demo has no file system. There the bytes are kept as a blob URL by name, for
// the session, and registered with the in-memory store all the same, so pages refer to
// them just as on the desktop.

const MEDIA_DIR = 'media'

const FOLDERS: Record<MediaKind, string> = { image: 'images', pdf: 'pdf', html: 'html' }

// The file names the app gives media files.
const MEDIA_NAME = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([a-z0-9]{1,8})$/

// Browser demo only: the blob URL of each file stored this session.
const blobs = new Map<string, string>()

// The uuid and extension of a media file name, or null for anything else.
export function splitMediaName(name: string): { uuid: string, ext: string } | null {
  const match = MEDIA_NAME.exec(name)
  return match ? { uuid: match[1], ext: match[2] } : null
}

// The folder in media/ that holds files of `kind`, e.g. images/.
export function mediaFolder(kind: MediaKind): string {
  return FOLDERS[kind]
}

// The absolute path of a media file. Desktop only.
export function mediaPath(kind: MediaKind, name: string): Promise<string> {
  return join(getNotesRoot(), MEDIA_DIR, FOLDERS[kind], name)
}

// Stores `bytes` as a new media file and returns its name. The file is written in full
// before it is registered (staged as .tmp, then renamed), and deleted again when the
// store won't take it, so a page never refers to a file that isn't tracked. A file left
// behind by a crash is swept up later. Throws when the file can't be written or
// registered.
export async function storeMedia(kind: MediaKind, bytes: Uint8Array, ext: string, type = ''): Promise<string> {
  // Taken up front, so a workspace switch meanwhile can't split the file from its row.
  const store = activeWorkspaceStore()
  const uuid = crypto.randomUUID()
  const name = `${uuid}.${ext}`

  if (!isTauri()) {
    await store.registerMedia({ uuid, kind, ext })
    blobs.set(name, URL.createObjectURL(new Blob([bytes as BlobPart], { type })))
    return name
  }

  const dir = await join(getNotesRoot(), MEDIA_DIR, FOLDERS[kind])
  const path = await join(dir, name)
  const tmp = `${path}.tmp`
  await mkdir(dir, { recursive: true })
  await writeFile(tmp, bytes)
  await rename(tmp, path)
  try {
    await store.registerMedia({ uuid, kind, ext })
  } catch (err) {
    await remove(path).catch(() => {})
    throw err
  }
  return name
}

// Copies the file `source` (a full path) into media/, registers it and returns its name.
// A file named as a media file (as a template's are) keeps its name, and one of that name
// that is there already is kept as it is, so a template's files are stored once however
// often it's used. Any other file gets a new uuid, keeping its extension. Desktop only.
// Throws when the file can't be copied or registered.
export async function importMediaFile(kind: MediaKind, source: string): Promise<string> {
  const store = activeWorkspaceStore()
  const fileName = source.split(/[\\/]/).pop() ?? ''
  const parts = splitMediaName(fileName) ?? { uuid: crypto.randomUUID(), ext: fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() }
  const name = `${parts.uuid}.${parts.ext}`

  const dir = await join(getNotesRoot(), MEDIA_DIR, FOLDERS[kind])
  const path = await join(dir, name)
  if (!(await exists(path))) {
    const tmp = `${path}.tmp`
    await mkdir(dir, { recursive: true })
    await copyFile(source, tmp)
    await rename(tmp, path)
  }
  await store.registerMedia({ uuid: parts.uuid, kind, ext: parts.ext })
  return name
}

// Copies a media file to `target` (a full path), for exports and templates. Desktop only.
export async function exportMediaFile(kind: MediaKind, name: string, target: string): Promise<void> {
  await copyFile(await mediaPath(kind, name), target)
}

// The URL the WebView loads a media file from: the file through Tauri's asset protocol,
// or in the browser demo its blob URL ('' for one it doesn't have). A file never changes
// once written (a new one gets a new name), so the URL can be cached for good.
export async function mediaUrl(kind: MediaKind, name: string): Promise<string> {
  if (!isTauri()) return blobs.get(name) ?? ''
  return convertFileSrc(await mediaPath(kind, name))
}
