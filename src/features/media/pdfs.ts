import { writeFile, mkdir } from '@tauri-apps/plugin-fs'
import { invoke } from '@tauri-apps/api/core'
import { join } from '@tauri-apps/api/path'
import { getNotesRoot } from '@/features/workspace'
import { pruneFolder } from '@/features/media/pruneFolder'
import { isTauri } from '@/shared/platform'

// Where PDFs added to a note live on disk, in a `pdf/` folder next to the page that
// owns them, the same way images do (see ./images):
//   <notesRoot>/notes/<pageUuid>/pdf/<pdfUuid>.pdf
//
// The file is always renamed to a fresh uuid, so two PDFs with the same name never
// clash and the block's name can change without touching the file. A page stores only
// that `<pdfUuid>.pdf` name; the path is rebuilt from the owning page when it's opened.
const NOTES_SUBDIR = 'notes'
const PDF_SUBDIR = 'pdf'

export const PDF_MIME_TYPE = 'application/pdf'

// True for a PDF, by its type or, when the OS doesn't report one, by its extension.
export function isPdfFile(file: File): boolean {
  return file.type === PDF_MIME_TYPE || /\.pdf$/i.test(file.name)
}

// The name a new PDF block shows: the file's own name, without its extension.
export function pdfDisplayName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim()
}

// True when `src` is one of our stored PDF refs, not the dev-mode blob fallback.
export function isStoredPdfRef(src: string): boolean {
  return src.length > 0 && !/^(https?:|data:|blob:)/i.test(src)
}

// Saves a PDF into its page's pdf/ folder and returns the `<uuid>.pdf` name to store.
// Outside Tauri (browser dev) there is no filesystem, so it falls back to a blob URL:
// the PDF still opens while developing, it just isn't kept.
export async function savePdf(file: File, pageUuid: string): Promise<string> {
  if (!isTauri()) return URL.createObjectURL(file)

  const name = `${crypto.randomUUID()}.pdf`
  const dir = await join(getNotesRoot(), NOTES_SUBDIR, pageUuid, PDF_SUBDIR)
  await mkdir(dir, { recursive: true })
  await writeFile(await join(dir, name), new Uint8Array(await file.arrayBuffer()))
  return name
}

// Opens a stored PDF in the system's PDF viewer. The `open_pdf` Rust command does the
// opening, since the workspace can be any folder and the opener plugin's JS scope is
// fixed at build time. Throws when the file is missing or can't be opened.
export async function openPdf(src: string, pageUuid: string): Promise<void> {
  if (!isTauri() || !isStoredPdfRef(src)) {
    window.open(src, '_blank', 'noopener')
    return
  }
  const path = await join(getNotesRoot(), NOTES_SUBDIR, pageUuid, PDF_SUBDIR, src)
  await invoke('open_pdf', { path })
}

// Deletes the page's PDF files that aren't in `keep`. See pruneFolder for when this
// may run.
export function prunePdfs(pageUuid: string, keep: () => Set<string>): Promise<void> {
  return pruneFolder(pageUuid, PDF_SUBDIR, keep)
}
