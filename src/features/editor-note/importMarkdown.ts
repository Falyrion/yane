import { getSchema, type JSONContent } from '@tiptap/core'
import { invoke } from '@tauri-apps/api/core'
import { message, open } from '@tauri-apps/plugin-dialog'
import { readTextFile } from '@tauri-apps/plugin-fs'
import { META_VERSION, syncPageLinks, useFilesStore, type PageMeta, type PageNode } from '@/features/pages'
import { saveImage, savePdf } from '@/features/media'
import { noteExtensions } from '@/features/editor-note/tiptap/noteExtensions'
import {
  createMarkdownImporter,
  localAssetRefs,
  plainTextNote,
  withAssets,
  type ImportedNote,
} from '@/features/editor-note/model/markdownImport'
import { collectPageLinks } from '@/features/editor-note/tiptap/extensions/page-reference/pageLinks'
import { serializeDoc } from '@/features/editor-note/model/noteDoc'
import { i18n } from '@/shared/i18n'
import { isTauri } from '@/shared/platform'
import { showDesktopOnly } from '@/shared/desktopOnly'

// "Import Markdown": picks Markdown files and makes a note page of each (see
// model/markdownImport for what becomes what). Each file's images and PDFs are
// copied into its page, and its wiki links point at the page of that name: one of
// the files imported along with it first, else a page already in the workspace.
//
// Desktop only: the browser build can't read the files next to a Markdown file.

const MARKDOWN_EXTENSIONS = ['md', 'markdown']

const MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  pdf: 'application/pdf',
}

interface PickedFile {
  path: string
  // The file's name without its extension.
  name: string
  // The uuid its page gets.
  uuid: string
}

export interface MarkdownImportResult {
  // The pages made, in the order of the files' names.
  pages: PageNode[]
}

function fileNameOf(path: string): string {
  return path.split(/[/\\]/).pop() ?? path
}

function withoutExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

function nameKey(name: string): string {
  return name.trim().toLowerCase()
}

// Finds the page a wiki link points at by its last part, `Page` in `Folder/Page`,
// ignoring case as Obsidian does: a file imported along with it first, since links
// name files, else a page in the workspace with that title.
function pageResolver(files: PickedFile[], pages: PageNode[]): (target: string) => string | null {
  const byName = new Map<string, string>()
  for (const file of files) if (!byName.has(nameKey(file.name))) byName.set(nameKey(file.name), file.uuid)
  const walk = (nodes: PageNode[]) => {
    for (const node of nodes) {
      if (!byName.has(nameKey(node.title))) byName.set(nameKey(node.title), node.uuid)
      walk(node.children ?? [])
    }
  }
  walk(pages)
  return (target) => byName.get(nameKey(target.split('/').pop() ?? target)) ?? null
}

// The reference as a path: Markdown writes spaces and other characters escaped
// (`my%20image.png`).
function decodeRef(ref: string): string {
  try {
    return decodeURI(ref)
  } catch {
    return ref
  }
}

// Copies one image or PDF the Markdown file shows into the page's folder, and
// returns the name it's stored under, or null when it couldn't be found or copied.
async function copyAsset(markdownPath: string, ref: string, pageUuid: string): Promise<string | null> {
  const reference = decodeRef(ref)
  const fileName = fileNameOf(reference)
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  const type = MIME_TYPES[ext]
  if (!type) return null
  try {
    const bytes = await invoke<ArrayBuffer>('read_import_asset', { markdownPath, reference })
    const file = new File([bytes], fileName, { type })
    return ext === 'pdf' ? await savePdf(file, pageUuid) : await saveImage(file, pageUuid)
  } catch (err) {
    console.warn(`[import] couldn't copy "${reference}" for ${markdownPath}:`, err)
    return null
  }
}

// Makes the page of one file. Returns the page and the pages it references, or null
// when it couldn't be made. `missing` counts the files it shows that weren't found.
async function importFile(
  file: PickedFile,
  parentUuid: string | null,
  context: {
    parse: ReturnType<typeof createMarkdownImporter>
    schema: ReturnType<typeof getSchema>
    resolvePage: (target: string) => string | null
    missing: { count: number }
  },
): Promise<{ page: PageNode, doc: JSONContent } | null> {
  let markdown: string
  try {
    markdown = await readTextFile(file.path)
  } catch (err) {
    console.error(`[import] couldn't read ${file.path}:`, err)
    return null
  }

  // A note the editor couldn't open would be lost, so then the file's text is kept
  // as it is.
  let note: ImportedNote
  try {
    note = context.parse(markdown, { fileName: file.name, resolvePage: context.resolvePage })
    context.schema.nodeFromJSON(note.doc).check()
  } catch (err) {
    console.warn(`[import] ${file.path} is imported as plain text:`, err)
    note = { title: file.name, doc: plainTextNote(markdown) }
  }

  const stored = new Map<string, string | null>()
  for (const ref of localAssetRefs(note.doc)) {
    const name = await copyAsset(file.path, ref, file.uuid)
    if (!name) context.missing.count++
    stored.set(ref, name)
  }
  const doc = withAssets(note.doc, stored)

  const meta: PageMeta = { version: META_VERSION, type: 'note', title: note.title || i18n.global.t('common.untitled') }
  const content = serializeDoc(context.schema.nodeFromJSON(doc).toJSON(), context.schema)
  const page = await useFilesStore().addImportedPage(parentUuid, { uuid: file.uuid, meta, content })
  return page ? { page, doc } : null
}

// Picks Markdown files and makes a page of each, as children of `parentUuid` or at
// the tree's root. Tells the user about files that couldn't be imported, and images
// or PDFs that weren't found. Outside Tauri it says this needs the desktop app.
export async function importMarkdownFiles(parentUuid: string | null): Promise<MarkdownImportResult> {
  if (!isTauri()) {
    showDesktopOnly()
    return { pages: [] }
  }

  const { t } = i18n.global
  const picked = await open({
    multiple: true,
    filters: [{ name: t('editorNote.import.filterName'), extensions: MARKDOWN_EXTENSIONS }],
  })
  const paths = (Array.isArray(picked) ? picked : picked ? [picked] : [])
    .slice()
    .sort((a, b) => fileNameOf(a).localeCompare(fileNameOf(b), undefined, { numeric: true }))
  if (paths.length === 0) return { pages: [] }

  const files: PickedFile[] = paths.map((path) => ({
    path,
    name: withoutExtension(fileNameOf(path)),
    uuid: crypto.randomUUID(),
  }))
  const extensions = noteExtensions()
  const context = {
    parse: createMarkdownImporter(extensions),
    schema: getSchema(extensions),
    resolvePage: pageResolver(files, useFilesStore().pages),
    missing: { count: 0 },
  }

  const made: { page: PageNode, doc: JSONContent }[] = []
  const failed: string[] = []
  for (const file of files) {
    const result = await importFile(file, parentUuid, context)
    if (result) made.push(result)
    else failed.push(fileNameOf(file.path))
  }

  // Once every page is there, so links between the imported files are kept too.
  await Promise.all(made.map(({ page, doc }) => syncPageLinks(page.uuid, collectPageLinks(doc))))

  const problems = [
    ...(failed.length > 0 ? [t('editorNote.import.failedFiles', { files: failed.join(', ') })] : []),
    ...(context.missing.count > 0 ? [t('editorNote.import.missingAssets', context.missing.count)] : []),
  ]
  if (problems.length > 0) {
    await message(problems.join('\n\n'), { title: t('editorNote.import.title'), kind: failed.length > 0 ? 'error' : 'warning' })
  }

  return { pages: made.map(({ page }) => page) }
}
