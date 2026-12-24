import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { Node, type AnyExtension, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'

// A Markdown import against the in-memory workspace store: the dialog, the files read and
// the files written are stand-ins, the importer, the media feature and the page tree the
// real ones.

// The files next to the picked Markdown files, by the reference written in them.
const vault = vi.hoisted(() => ({
  markdown: new Map<string, string>(),
  assets: new Map<string, number[]>(),
  written: [] as string[],
}))

vi.mock('@/shared/platform', () => ({ isTauri: () => true, isMacOS: () => false }))
vi.mock('@/features/workspace', () => ({
  getNotesRoot: () => 'root',
  currentNotesRoot: () => 'root',
  onBeforeRootChange: () => () => {},
}))
vi.mock('@/features/settings', () => ({ currentSettings: () => ({ optimizeImages: false }) }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), message: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
  invoke: vi.fn(async (command: string, args: { reference: string }) => {
    const bytes = command === 'read_import_asset' ? vault.assets.get(args.reference) : undefined
    if (!bytes) throw new Error('the file wasn\'t found')
    return new Uint8Array(bytes).buffer
  }),
}))
vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: async (path: string) => {
    const text = vault.markdown.get(path)
    if (text === undefined) throw new Error('not found')
    return text
  },
  mkdir: async () => {},
  writeFile: async () => {},
  rename: async (_from: string, to: string) => { vault.written.push(to) },
  remove: async () => {},
}))
// The pages feature's index holds components this test can't load.
vi.mock('@/features/pages', async () => ({
  ...(await vi.importActual<object>('../pages/model/pageFile')),
  ...(await vi.importActual<object>('../pages/stores/useFilesStore')),
  ...(await vi.importActual<object>('../pages/persistence/syncPageLinks')),
}))
// The editor's extensions, minus the Vue node views: stand-ins of the same name and
// attributes (as in model/markdownImport.test.ts).
vi.mock('@/features/editor-note/tiptap/noteExtensions', () => ({ noteExtensions: () => extensions }))

const extensions: AnyExtension[] = [
  StarterKit,
  Image.configure({ inline: false }).extend({
    addAttributes() {
      return { ...this.parent?.(), width: { default: null } }
    },
  }),
  Node.create({ name: 'pageReference', group: 'inline', inline: true, atom: true, addAttributes: () => ({ pageId: { default: null } }) }),
  Node.create({ name: 'pdfBlock', group: 'block', atom: true, addAttributes: () => ({ src: { default: null }, name: { default: '' } }) }),
  Node.create({ name: 'callout', group: 'block', content: 'block+', addAttributes: () => ({ emoji: { default: '💡' } }) }),
]

import { message, open } from '@tauri-apps/plugin-dialog'
import { MemoryWorkspaceStore, setActiveWorkspaceStore, splitMediaName } from '@/features/storage'
import { importMarkdownFiles } from './importMarkdown'

let store: MemoryWorkspaceStore

beforeEach(() => {
  setActivePinia(createPinia())
  vault.markdown.clear()
  vault.assets.clear()
  vault.written = []
  vi.mocked(message).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  store = new MemoryWorkspaceStore()
  setActiveWorkspaceStore(store)
})

// The blocks of a page's body with a file, by type, with their src.
async function filesOf(uuid: string): Promise<[string, string][]> {
  const loaded = await store.loadPage(uuid)
  if (loaded.status !== 'ok') throw new Error(`page ${uuid} is ${loaded.status}`)
  const found: [string, string][] = []
  const walk = (node: JSONContent) => {
    if (typeof node.attrs?.src === 'string') found.push([node.type!, node.attrs.src])
    node.content?.forEach(walk)
  }
  walk(JSON.parse(loaded.content))
  return found
}

// Whether the store takes `name` as a banner, which it only does for a registered image.
async function isRegisteredImage(name: string): Promise<boolean> {
  const page = await store.createPage({
    uuid: crypto.randomUUID(), type: 'note', title: 't', parentUuid: null, sortKey: 'a0', content: '{}', contentVersion: 1, links: [],
  })
  return store.updatePageMeta(page!.uuid, { banner: { file: name, offsetY: 0 } }).then(() => true, () => false)
}

describe('importMarkdownFiles', () => {
  it('imports an Obsidian note with its images and PDFs as media files', async () => {
    vault.markdown.set('vault/Trip.md', [
      '# Trip',
      '',
      '![[beach.png]]',
      '',
      '![Sunset](img/sunset.jpg)',
      '',
      '![[guide.pdf]]',
      '',
      '![[missing.png]]',
      '',
      '![[beach.png|300]]',
      '',
      'See [[Packing]].',
    ].join('\n'))
    vault.markdown.set('vault/Packing.md', '# Packing\n\nSocks.')
    vault.assets.set('beach.png', [1])
    vault.assets.set('img/sunset.jpg', [2])
    vault.assets.set('guide.pdf', [3])
    vi.mocked(open).mockResolvedValueOnce(['vault/Trip.md', 'vault/Packing.md'])

    const { pages } = await importMarkdownFiles(null)
    expect(pages.map((page) => page.title)).toEqual(['Packing', 'Trip'])
    const [packing, trip] = pages

    const files = await filesOf(trip.uuid)
    expect(files.map(([type]) => type)).toEqual(['image', 'image', 'pdfBlock', 'image'])
    const [beach, sunset, guide, beachAgain] = files.map(([, src]) => src)
    for (const name of [beach, sunset, guide]) expect(splitMediaName(name), name).not.toBeNull()
    expect([splitMediaName(beach)?.ext, splitMediaName(sunset)?.ext, splitMediaName(guide)?.ext]).toEqual(['png', 'jpg', 'pdf'])
    expect(beachAgain, 'a file shown twice is stored once').toBe(beach)
    const loaded = await store.loadPage(trip.uuid)
    expect(loaded.status === 'ok' && loaded.content, 'a file not found is left as text').toContain('missing.png')

    expect(vault.written.sort()).toEqual([`root/media/images/${beach}`, `root/media/images/${sunset}`, `root/media/pdf/${guide}`].sort())
    expect(await isRegisteredImage(beach)).toBe(true)
    expect(await isRegisteredImage(sunset)).toBe(true)

    expect((await store.loadLinks())[trip.uuid]).toEqual([packing.uuid])
    expect(message).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('1'), expect.objectContaining({ kind: 'warning' }))
  })

  it('makes no page and copies nothing when nothing is picked', async () => {
    vi.mocked(open).mockResolvedValueOnce(null)
    expect(await importMarkdownFiles(null)).toEqual({ pages: [] })
    expect(await store.loadTree()).toEqual([])
    expect(vault.written).toEqual([])
  })
})
