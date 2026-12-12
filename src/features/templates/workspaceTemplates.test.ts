import { beforeEach, describe, expect, it, vi } from 'vitest'

// The templates folder: each folder's files by name.
const disk = vi.hoisted(() => ({ folders: null as Record<string, Record<string, string>> | null }))
let tauri = true

const ROOT = 'root/.yane/templates'

function fileAt(path: string): string | undefined {
  const [folder, ...file] = path.slice(ROOT.length + 1).split('/')
  return disk.folders?.[folder]?.[file.join('/')]
}

vi.mock('@/shared/platform', () => ({ isTauri: () => tauri }))
vi.mock('@/features/workspace', () => ({ appFolderPath: async (name: string) => `root/.yane/${name}` }))
// The pages feature exports Vue components, which the test runner doesn't load.
vi.mock('@/features/pages', async () => ({
  parseMeta: (await vi.importActual<typeof import('../pages/model/pageFile')>('../pages/model/pageFile')).parseMeta,
  useFilesStore: () => ({}),
}))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => fileAt(path) !== undefined,
  readTextFile: async (path: string) => {
    const text = fileAt(path)
    if (text === undefined) throw new Error('not found')
    return text
  },
  readDir: async () => {
    if (!disk.folders) throw new Error('not found')
    return [
      ...Object.keys(disk.folders).map((name) => ({ name, isDirectory: true, isFile: false })),
      { name: 'notes.txt', isDirectory: false, isFile: true },
    ]
  },
}))

import { readWorkspaceTemplates } from './workspaceTemplates'

const NOTE = '{"type":"doc","content":[]}'
const BOARD = '{"version":1,"items":[]}'
const meta = (title: string, more: object = {}) => JSON.stringify({ version: 1, type: 'note', title, ...more })

beforeEach(() => {
  tauri = true
  disk.folders = null
  vi.spyOn(console, 'warn').mockReset().mockImplementation(() => {})
})

describe('readWorkspaceTemplates', () => {
  it('is empty without a templates folder and outside the desktop app', async () => {
    expect(await readWorkspaceTemplates()).toEqual([])

    disk.folders = { plan: { 'meta.json': meta('Plan'), 'content.json': NOTE } }
    tauri = false
    expect(await readWorkspaceTemplates()).toEqual([])
  })

  it('lists each folder by title, with where its files are', async () => {
    disk.folders = {
      a: { 'meta.json': meta('Weekly plan', { icon: '📅' }), 'content.json': NOTE },
      b: { 'meta.json': meta('Board', { type: 'whiteboard' }), 'content.json': BOARD },
    }
    const templates = await readWorkspaceTemplates()
    expect(templates.map(({ id, filesFrom }) => [id, filesFrom])).toEqual([['b', `${ROOT}/b`], ['a', `${ROOT}/a`]])
    expect(templates[1].meta).toEqual({ version: 1, type: 'note', title: 'Weekly plan', icon: '📅' })
    expect(await templates[0].loadContent()).toBe(BOARD)
    expect(await templates[1].loadContent()).toBe(NOTE)
  })

  it("leaves out folders that aren't a template", async () => {
    disk.folders = {
      good: { 'meta.json': meta('Good'), 'content.json': NOTE },
      damaged: { 'meta.json': '{ nope', 'content.json': NOTE },
      noMeta: { 'content.json': NOTE },
      noContent: { 'meta.json': meta('No content') },
    }
    expect((await readWorkspaceTemplates()).map(({ id }) => id)).toEqual(['good'])
  })

  it('keeps a banner only when its image is there', async () => {
    const banner = { file: 'banner.webp', offsetY: 50 }
    disk.folders = {
      a: { 'meta.json': meta('A', { banner }), 'content.json': NOTE, 'banner.webp': 'image' },
      b: { 'meta.json': meta('B', { banner }), 'content.json': NOTE },
    }
    const [a, b] = await readWorkspaceTemplates()
    expect(a.meta.banner).toEqual(banner)
    expect(b.meta.banner).toBeUndefined()
  })

  it("refuses content that is damaged or another type's", async () => {
    disk.folders = {
      a: { 'meta.json': meta('A'), 'content.json': '{ nope' },
      b: { 'meta.json': meta('B'), 'content.json': BOARD },
    }
    const [a, b] = await readWorkspaceTemplates()
    await expect(a.loadContent()).rejects.toThrow()
    await expect(b.loadContent()).rejects.toThrow('not a note')
  })
})
