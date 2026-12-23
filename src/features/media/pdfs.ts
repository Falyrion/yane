import { invoke } from '@tauri-apps/api/core'
import { mediaPath, mediaUrl, storeMedia } from '@/features/media/mediaFiles'
import { isTauri } from '@/shared/platform'

// PDFs added to a note. They are media files (see mediaFiles.ts), always named by a fresh
// uuid, so two PDFs with the same name never clash and the block's name can change without
// touching the file. A page stores only the `<uuid>.pdf` name.

export const PDF_MIME_TYPE = 'application/pdf'

// True for a PDF, by its type or, when the OS doesn't report one, by its extension.
export function isPdfFile(file: File): boolean {
  return file.type === PDF_MIME_TYPE || /\.pdf$/i.test(file.name)
}

// The name a new PDF block shows: the file's own name, without its extension.
export function pdfDisplayName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').trim()
}

// True when `src` is one of our stored PDF refs, not an external or blob URL.
export function isStoredPdfRef(src: string): boolean {
  return src.length > 0 && !/^(https?:|data:|blob:)/i.test(src)
}

// Saves a PDF as a media file and returns the `<uuid>.pdf` name to store.
export async function savePdf(file: File): Promise<string> {
  return storeMedia('pdf', new Uint8Array(await file.arrayBuffer()), 'pdf', PDF_MIME_TYPE)
}

// Opens a stored PDF in the system's PDF viewer. The `open_pdf` Rust command does the
// opening, since the workspace can be any folder and the opener plugin's JS scope is
// fixed at build time. The browser demo opens it in a new tab. Throws when the file is
// missing or can't be opened.
export async function openPdf(src: string): Promise<void> {
  if (!isStoredPdfRef(src)) {
    window.open(src, '_blank', 'noopener')
    return
  }
  if (!isTauri()) {
    window.open(await mediaUrl('pdf', src), '_blank', 'noopener')
    return
  }
  await invoke('open_pdf', { path: await mediaPath('pdf', src) })
}
