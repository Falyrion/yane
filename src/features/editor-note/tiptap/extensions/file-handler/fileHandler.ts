import FileHandler from '@tiptap/extension-file-handler'
import type { Editor, JSONContent } from '@tiptap/core'

import { isPdfFile, PDF_MIME_TYPE, pdfDisplayName, saveImage, savePdf } from '@/features/media'

// The file types we accept on paste/drop: images and PDFs. Anything else falls
// through to the editor's default handling untouched.
const MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'image/bmp',
  'image/avif',
  PDF_MIME_TYPE,
]

// Saves one file as a media file and returns the node that shows it: a block image for
// an image, a PDF block for a PDF. Null for any other file.
export async function nodeForFile(file: File): Promise<JSONContent | null> {
  if (file.type.startsWith('image/')) {
    return { type: 'image', attrs: { src: await saveImage(file) } }
  }
  if (isPdfFile(file)) {
    return { type: 'pdfBlock', attrs: { src: await savePdf(file), name: pdfDisplayName(file.name) } }
  }
  return null
}

// Saves each file to disk and inserts the node that shows it. Inserts sequentially,
// advancing the insert position past each new node so multiple files (a multi-file
// drop/paste) land in order rather than on top of one another. `pos` is the drop
// position; for paste it's undefined and we start at the current selection.
export async function insertFiles(editor: Editor, files: File[], pos?: number): Promise<void> {
  let at = pos ?? editor.state.selection.to
  let inserted = false

  for (const file of files) {
    const node = await nodeForFile(file)
    if (!node || editor.isDestroyed) continue
    editor.chain().insertContentAt(at, node).run()
    // Continue after the node we just inserted.
    at = editor.state.selection.to
    inserted = true
  }

  if (inserted) editor.chain().focus().run()
}

/**
 * Catches images and PDFs pasted or dropped into the editor, saves them as media
 * files (see the media feature), and inserts a block
 * image or a PDF block referencing the stored file. `consumePasteEvent` stops the
 * default paste rules from also inserting an image (which would duplicate it) when
 * the clipboard carries both the file and an <img> HTML representation.
 */
export const MediaFileHandler = FileHandler.configure({
  allowedMimeTypes: MIME_TYPES,
  consumePasteEvent: true,
  onDrop: (editor, files, pos) => {
    void insertFiles(editor, files, pos)
  },
  onPaste: (editor, files) => {
    void insertFiles(editor, files)
  },
})
