import { writeFile, mkdir } from '@tauri-apps/plugin-fs'
import { convertFileSrc } from '@tauri-apps/api/core'
import { join } from '@tauri-apps/api/path'
import { currentSettings } from '@/features/settings'
import { getNotesRoot } from '@/features/workspace'
import { pruneFolder } from '@/features/media/pruneFolder'
import { prepareOptimizedImage, prepareOriginalImage, type PreparedImage } from '@/shared/imageProcessing'
import { isTauri } from '@/shared/platform'

// Where pasted, dropped and picked images live on disk, for notes and whiteboards
// alike, in an `images/` folder next to the page that owns them:
//   <notesRoot>/notes/<pageUuid>/images/<imgUuid>.<ext>
//
// A page stores only the file's name (`<imgUuid>.<ext>`), not its path. An image
// belongs to the page it's in, so the absolute path and asset URL are rebuilt when it's
// shown. The extension stays in the name because the file can't be located from the
// uuid alone. That keeps the layout on disk a detail of this module.
const NOTES_SUBDIR = 'notes'
const IMAGES_SUBDIR = 'images'

// External srcs we never own: pasted web-image links and the dev-mode blob fallback.
// Everything else (a page-local `<uuid>.<ext>` name) is a ref to a file we manage.
function isExternalSrc(src: string): boolean {
  return /^(https?:|data:|blob:)/i.test(src)
}

// True when `src` is one of our stored image refs, not an external URL.
export function isStoredImageRef(src: string): boolean {
  return src.length > 0 && !isExternalSrc(src)
}

// Optimize (scale to 2K + WebP) or keep the original, per the user's setting. GIFs
// and SVGs always stay original (see imageProcessing).
export function prepareImage(file: File): Promise<PreparedImage> {
  return currentSettings().optimizeImages ? prepareOptimizedImage(file) : prepareOriginalImage(file)
}

// Saves an image file into its page's images/ folder and returns the `<uuid>.<ext>`
// name to store. Outside Tauri (browser dev) there is no filesystem, so it falls back
// to a blob URL: the image still shows while developing, it just isn't kept.
export async function saveImage(file: File, pageUuid: string): Promise<string> {
  if (!isTauri()) return URL.createObjectURL(file)

  const { bytes, ext } = await prepareImage(file)
  const name = `${crypto.randomUUID()}.${ext}`
  const dir = await join(getNotesRoot(), NOTES_SUBDIR, pageUuid, IMAGES_SUBDIR)
  await mkdir(dir, { recursive: true })
  await writeFile(await join(dir, name), bytes)
  return name
}

// Turns a stored ref into a URL the WebView can load, through Tauri's asset protocol.
// External srcs pass through unchanged.
export async function resolveImageSrc(src: string, pageUuid: string): Promise<string> {
  if (!isStoredImageRef(src) || !isTauri()) return src
  return convertFileSrc(await join(getNotesRoot(), NOTES_SUBDIR, pageUuid, IMAGES_SUBDIR, src))
}

// Deletes the page's image files that aren't in `keep`, which each editor works out
// from its own content. See pruneFolder for when this may run.
export function pruneImages(pageUuid: string, keep: () => Set<string>): Promise<void> {
  return pruneFolder(pageUuid, IMAGES_SUBDIR, keep)
}
