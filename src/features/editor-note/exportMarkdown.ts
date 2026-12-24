import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { downloadDir, join } from '@tauri-apps/api/path'
import type { MarkdownExport } from '@/features/editor-note/model/markdownExport'
import { i18n } from '@/shared/i18n'
import { revealInExplorer } from '@/shared/platform/reveal'

// "Export as Markdown" in the desktop app: asks where to save the note, starting in
// Downloads with its title as the file name, then writes it there with the images and
// PDFs it links to copied into images/ and pdf/ next to it, so the links work in any
// Markdown editor, and shows it in the file explorer.
//
// The writing is done by the export_markdown command (src-tauri/src/export.rs): picking a
// file in the dialog lets the WebView write that file only, not the folders next to it.

const MARKDOWN_EXTENSIONS = ['md', 'markdown']

// Saves `exported` under a name the user picks, `fileName` suggested. A media file that is
// missing from the workspace is left out with a warning. Returns false when the dialog
// was cancelled. Throws when the file couldn't be written; revealing it is best-effort.
export async function saveMarkdownExport(fileName: string, exported: MarkdownExport): Promise<boolean> {
  const { t } = i18n.global

  // Start in Downloads; where that isn't set up (some Linux systems), the dialog opens
  // in its own default folder with just the name filled in.
  let defaultPath = fileName
  try {
    defaultPath = await join(await downloadDir(), fileName)
  } catch {
    // Keep the bare name.
  }

  const path = await save({
    title: t('editorNote.menu.exportMarkdown'),
    defaultPath,
    filters: [{ name: t('editorNote.import.filterName'), extensions: MARKDOWN_EXTENSIONS }],
  })
  if (!path) return false

  const leftOut = await invoke<string[]>('export_markdown', { path, text: exported.text, files: exported.files })
  if (leftOut.length > 0) console.warn(`[export] left out of ${path}, as they are missing:`, leftOut)

  try {
    await revealInExplorer(path)
  } catch {
    // Saved all the same; the OS just wouldn't show it.
  }
  return true
}
