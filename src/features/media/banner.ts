import { readDir, remove, rename, writeFile } from '@tauri-apps/plugin-fs'
import { convertFileSrc } from '@tauri-apps/api/core'
import { join } from '@tauri-apps/api/path'
import { getNotesRoot } from '@/features/workspace'
import { prepareImage } from '@/features/media/images'
import { isTauri } from '@/shared/platform'

// A note's banner (cover) image, kept in the page's own folder, next to meta.json:
//   <notesRoot>/notes/<pageUuid>/banner.<ext>
//
// The format follows the "optimize imported images" setting, like any other image:
// PNG/JPG/AVIF become WebP when it's on, GIFs always keep their bytes (and animation).
// SVG isn't accepted. meta.json names the file (`banner.<ext>`), so it says which of
// the files is the banner; everything else named banner.* is left over and deleted.
//
// The files are only written here. Which banner a page has is meta.json's business,
// so saving and removing take a `commit` that writes meta, and order the file work
// around it: a crash at any point leaves either the old banner or the new one, and
// at worst a stray file that the next load cleans up.
//
// There is no undo: removing or replacing a banner deletes the old file right away.

const NOTES_SUBDIR = 'notes'
const BANNER_PREFIX = 'banner.'

// What the picker offers, and what's accepted from it. The picker's filter is only
// a hint (its "All files" option still allows anything), so files are checked again.
export const BANNER_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif,image/gif'
const BANNER_TYPES = new Set(BANNER_ACCEPT.split(','))

export function isBannerFile(file: File): boolean {
  return BANNER_TYPES.has(file.type)
}

// -----------------------------------------------------------------------------
// Cache key
// -----------------------------------------------------------------------------
// The banner's URL is the same every time its file is replaced, so the WebView would
// keep showing the old image from its cache. A `?v=` query that changes with every
// save avoids that. The key is never stored: each launch starts with a fresh one, so
// a cache that outlives a restart can't serve an old image either.

const sessionKey = crypto.randomUUID().slice(0, 8)
const pageKeys = new Map<string, string>()

function cacheKey(pageUuid: string): string {
  return pageKeys.get(pageUuid) ?? sessionKey
}

function renewCacheKey(pageUuid: string) {
  pageKeys.set(pageUuid, crypto.randomUUID().slice(0, 8))
}

// Outside Tauri (browser dev) there's no filesystem: a banner is shown from a blob
// URL for the session and not kept.
const devBlobs = new Map<string, string>()

// -----------------------------------------------------------------------------
// Saving and removing
// -----------------------------------------------------------------------------

// The banner work running for each page. While it runs, cleanup on load leaves the
// page alone: a file may already be written that meta.json doesn't name yet.
const pending = new Map<string, Promise<unknown>>()

function track<T>(pageUuid: string, work: Promise<T>): Promise<T> {
  pending.set(pageUuid, work)
  const clear = () => {
    if (pending.get(pageUuid) === work) pending.delete(pageUuid)
  }
  work.then(clear, clear)
  return work
}

async function pageDir(pageUuid: string): Promise<string> {
  return join(getNotesRoot(), NOTES_SUBDIR, pageUuid)
}

// Deletes every banner.* file of the page but `keep` (a file name, or null for none).
// Best-effort: a locked file stays and goes on a later cleanup.
async function deleteBannerFiles(dir: string, keep: string | null): Promise<void> {
  let entries
  try {
    entries = await readDir(dir)
  } catch {
    return // the page folder is gone
  }
  for (const entry of entries) {
    if (!entry.isFile || !entry.name.startsWith(BANNER_PREFIX) || entry.name === keep) continue
    try {
      await remove(await join(dir, entry.name))
    } catch {
      // Already gone or momentarily locked.
    }
  }
}

// Saves `file` as the page's banner. `commit` gets the new file name, writes it to
// meta.json, and resolves to whether that worked. Returns the name, or null when the
// meta couldn't be written (the page then keeps the banner it had). Throws when the
// image couldn't be written at all.
//
// Order: the image goes in first (staged, then renamed over any file of the same
// name), then meta.json, and only then are the other banner files deleted.
export function saveBanner(
  file: File,
  pageUuid: string,
  commit: (file: string) => Promise<boolean>,
): Promise<string | null> {
  return track(pageUuid, (async () => {
    // Nothing is written outside Tauri, so `commit` always reports false there.
    if (!isTauri()) {
      const name = `${BANNER_PREFIX}${file.type.split('/')[1] ?? 'img'}`
      await commit(name)
      const old = devBlobs.get(pageUuid)
      if (old) URL.revokeObjectURL(old)
      devBlobs.set(pageUuid, URL.createObjectURL(file))
      return name
    }

    // Built up front, so a page or workspace switch while the image is processed
    // can't send the file anywhere else.
    const dir = await pageDir(pageUuid)
    const { bytes, ext } = await prepareImage(file)
    const name = `${BANNER_PREFIX}${ext}`
    const path = await join(dir, name)
    const tmp = `${path}.tmp`

    await writeFile(tmp, bytes)
    await rename(tmp, path)
    renewCacheKey(pageUuid)

    // meta.json still names the old banner. A file of the same name was replaced and
    // is the banner either way; one of another name is left for the next load's
    // cleanup, which knows which file meta.json names.
    if (!(await commit(name))) return null

    await deleteBannerFiles(dir, name)
    return name
  })())
}

// Removes the page's banner. `commit` writes meta.json without it, and resolves to
// whether that worked. The files are deleted only after that, so a failed write
// leaves the banner as it was. Resolves to whether the banner was removed.
export function removeBanner(pageUuid: string, commit: () => Promise<boolean>): Promise<boolean> {
  return track(pageUuid, (async () => {
    if (!isTauri()) {
      await commit() // reports false outside Tauri, where nothing is written
      const old = devBlobs.get(pageUuid)
      if (old) URL.revokeObjectURL(old)
      devBlobs.delete(pageUuid)
      return true
    }

    if (!(await commit())) return false
    await deleteBannerFiles(await pageDir(pageUuid), null)
    return true
  })())
}

// Deletes banner files meta.json doesn't name: left over from a crash between the
// steps of a save or remove. `keep` is the file meta.json names, or null. Runs when a
// page is loaded, and skips a page whose banner is being saved or removed right now.
export async function cleanUpBannerFiles(pageUuid: string, keep: string | null): Promise<void> {
  if (!isTauri() || pending.has(pageUuid)) return
  await deleteBannerFiles(await pageDir(pageUuid), keep)
}

// -----------------------------------------------------------------------------
// Showing
// -----------------------------------------------------------------------------

// The URL the WebView loads the banner from: the file through Tauri's asset
// protocol, with the cache key. In browser dev, the session's blob URL, if any.
export async function resolveBannerSrc(pageUuid: string, file: string): Promise<string> {
  if (!isTauri()) return devBlobs.get(pageUuid) ?? ''
  const path = await join(await pageDir(pageUuid), file)
  return `${convertFileSrc(path)}?v=${cacheKey(pageUuid)}`
}
