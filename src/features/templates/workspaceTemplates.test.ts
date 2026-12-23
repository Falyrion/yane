import { beforeEach, describe, expect, it, vi } from 'vitest'

// The templates folder: each folder's files by name.
const disk = vi.hoisted(() => ({ folders: null as Record<string, Record<string, string>> | null }))
let tauri = true

const ROOT = 'root/templates'

function fileAt(path: string): string | undefined {
  const [folder, ...file] = path.slice(ROOT.length + 1).split('/')
  return disk.folders?.[folder]?.[file.join('/')]
}

vi.mock('@/shared/platform', () => ({ isTauri: () => tauri }))
vi.mock('@/features/workspace', () => ({ appFolderPath: async (name: string) => `root/${name}` }))
// The pages feature exports Vue components, which the test runner doesn't load. Reading
// a bundle is tested there: here it's whether the folder holds a meta.json.
vi.mock('@/features/pages', () => ({
  readBundle: async (dir: string) => {
    const meta = fileAt(`${dir}/meta.json`)
    if (meta === undefined) throw new Error('not a bundle')
    return { meta: JSON.parse(meta), loadContent: async () => fileAt(`${dir}/content.json`) }
  },
  useFilesStore: () => ({}),
}))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({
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

  it('lists each bundle by title, with where it is', async () => {
    disk.folders = {
      a: { 'meta.json': meta('Weekly plan', { icon: '📅' }), 'content.json': NOTE },
      b: { 'meta.json': meta('Board', { type: 'whiteboard' }), 'content.json': BOARD },
    }
    const templates = await readWorkspaceTemplates()
    expect(templates.map(({ id, bundle }) => [id, bundle])).toEqual([['b', `${ROOT}/b`], ['a', `${ROOT}/a`]])
    expect(templates[1].meta).toEqual({ version: 1, type: 'note', title: 'Weekly plan', icon: '📅' })
    expect(await templates[0].loadContent()).toBe(BOARD)
    expect(await templates[1].loadContent()).toBe(NOTE)
  })

  it("leaves out folders that aren't a template", async () => {
    disk.folders = {
      good: { 'meta.json': meta('Good'), 'content.json': NOTE },
      noMeta: { 'content.json': NOTE },
    }
    expect((await readWorkspaceTemplates()).map(({ id }) => id)).toEqual(['good'])
    expect(console.warn).toHaveBeenCalledOnce()
  })
})
