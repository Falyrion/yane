import { readTextFile } from '@tauri-apps/plugin-fs'
import { mediaPath, mediaUrl, storeMedia } from '@/features/media/mediaFiles'
import { isTauri } from '@/shared/platform'

// The HTML files of a note's HTML embed blocks. They are media files (see mediaFiles.ts):
// the picked file is copied in under a fresh uuid, so the block shows the copy, not the
// original. That copy, media/html/<uuid>.html, is the file to edit by hand. A page stores
// only the `<uuid>.html` name.
//
// A block shows one file: anything it links to by a relative path (a separate .css or
// .js) isn't copied along and wouldn't load, so the file has to carry its own CSS and
// scripts.

// What the file picker offers.
export const HTML_ACCEPT = '.html,.htm,text/html'

// True for an HTML file, by its type or, when the OS doesn't report one, by its extension.
export function isHtmlFile(file: File): boolean {
  return file.type === 'text/html' || /\.html?$/i.test(file.name)
}

// True when `src` is one of our stored HTML refs, not an external or blob URL.
export function isStoredHtmlRef(src: unknown): src is string {
  return typeof src === 'string' && src.length > 0 && !/^(https?:|data:|blob:)/i.test(src)
}

// Copies an HTML file in as a media file and returns the `<uuid>.html` name to store. The
// bytes are kept as they are.
export async function saveHtml(file: File): Promise<string> {
  return storeMedia('html', new Uint8Array(await file.arrayBuffer()), 'html', 'text/html')
}

// The text of a stored HTML file, read fresh each time, so changes made in another editor
// show on the next load. Read as UTF-8. Throws when the file is missing or unreadable,
// or for a ref that isn't a stored file.
export async function readHtml(src: string): Promise<string> {
  if (!isStoredHtmlRef(src)) throw new Error(`not a stored HTML file: ${src}`)
  if (isTauri()) return readTextFile(await mediaPath('html', src))

  const url = await mediaUrl('html', src)
  if (!url) throw new Error(`no such HTML file: ${src}`)
  return (await fetch(url)).text()
}
