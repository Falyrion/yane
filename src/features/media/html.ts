import { writeFile, mkdir, readTextFile } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { getNotesRoot } from '@/features/workspace'
import { pruneFolder } from '@/features/media/pruneFolder'
import { isTauri } from '@/shared/platform'

// Where the HTML files of a note's HTML embed blocks live on disk, in an `html/` folder
// next to the page that owns them, the same way PDFs do (see ./pdfs):
//   <notesRoot>/notes/<pageUuid>/html/<htmlUuid>.html
//
// The picked file is copied there under a fresh uuid, so the block shows the copy, not
// the original: that's the file to edit (Reveal in file explorer finds it). A page
// stores only the `<htmlUuid>.html` name; the path is rebuilt from the owning page.
//
// A block shows one file: anything it links to by a relative path (a separate .css or
// .js) isn't copied along and wouldn't load, so the file has to carry its own CSS and
// scripts.
const NOTES_SUBDIR = 'notes'
const HTML_SUBDIR = 'html'

// What the file picker offers.
export const HTML_ACCEPT = '.html,.htm,text/html'

// True for an HTML file, by its type or, when the OS doesn't report one, by its extension.
export function isHtmlFile(file: File): boolean {
  return file.type === 'text/html' || /\.html?$/i.test(file.name)
}

// True when `src` is one of our stored HTML refs, not the dev-mode blob fallback.
export function isStoredHtmlRef(src: unknown): src is string {
  return typeof src === 'string' && src.length > 0 && !/^(https?:|data:|blob:)/i.test(src)
}

async function htmlPath(src: string, pageUuid: string): Promise<string> {
  return join(getNotesRoot(), NOTES_SUBDIR, pageUuid, HTML_SUBDIR, src)
}

// Copies an HTML file into its page's html/ folder and returns the `<uuid>.html` name
// to store. The bytes are kept as they are. Outside Tauri (browser dev) there is no
// filesystem, so it falls back to a blob URL: the block still shows the file while
// developing, it just isn't kept.
export async function saveHtml(file: File, pageUuid: string): Promise<string> {
  if (!isTauri()) return URL.createObjectURL(file)

  const name = `${crypto.randomUUID()}.html`
  const dir = await join(getNotesRoot(), NOTES_SUBDIR, pageUuid, HTML_SUBDIR)
  await mkdir(dir, { recursive: true })
  await writeFile(await join(dir, name), new Uint8Array(await file.arrayBuffer()))
  return name
}

// The text of a stored HTML file, read fresh from disk each time, so changes made in
// another editor show on the next load. Read as UTF-8. Throws when the file is
// missing or unreadable, or for a ref that isn't a stored file.
export async function readHtml(src: string, pageUuid: string): Promise<string> {
  if (!isTauri() || !isStoredHtmlRef(src)) throw new Error(`not a stored HTML file: ${src}`)
  return readTextFile(await htmlPath(src, pageUuid))
}

// Deletes the page's HTML files that aren't in `keep`. See pruneFolder for when this
// may run.
export function pruneHtml(pageUuid: string, keep: () => Set<string>): Promise<void> {
  return pruneFolder(pageUuid, HTML_SUBDIR, keep)
}
