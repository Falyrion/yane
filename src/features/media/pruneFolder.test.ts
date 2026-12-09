import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root' }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({ readDir: vi.fn(), remove: vi.fn() }))

import { readDir, remove } from '@tauri-apps/plugin-fs'
import { pruneFolder } from './pruneFolder'

const DIR = 'root/notes/page/images'
const file = (name: string) => ({ name, isFile: true, isDirectory: false, isSymlink: false })

// A folder on a fake disk, which remove() takes files out of.
function folderWith(...names: string[]) {
  const files = new Set(names)
  vi.mocked(readDir).mockImplementation(async () => [...files].map(file))
  vi.mocked(remove).mockImplementation(async (path) => {
    files.delete(String(path).split('/').pop()!)
  })
}

beforeEach(() => {
  vi.mocked(readDir).mockReset()
  vi.mocked(remove).mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('pruneFolder', () => {
  it('deletes only what is not kept', async () => {
    folderWith('used.jpg', 'unused.jpg')
    await pruneFolder('page', 'images', () => new Set(['used.jpg']))
    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith(`${DIR}/unused.jpg`)
  })

  it('removes the folder once nothing is left in it', async () => {
    folderWith('unused.jpg')
    await pruneFolder('page', 'images', () => new Set())
    expect(remove).toHaveBeenCalledWith(`${DIR}/unused.jpg`)
    expect(remove).toHaveBeenCalledWith(DIR)
  })

  it('leaves the folder while it still has files', async () => {
    folderWith('used.jpg')
    await pruneFolder('page', 'images', () => new Set(['used.jpg']))
    expect(remove).not.toHaveBeenCalled()
  })

  it('deletes nothing when the list of what to keep cannot be worked out', async () => {
    folderWith('a.jpg', 'b.jpg')
    await pruneFolder('page', 'images', () => {
      throw new Error('corrupt')
    })
    expect(remove).not.toHaveBeenCalled()
  })

  it('does not work out what to keep when there is nothing to judge', async () => {
    folderWith()
    const keep = vi.fn(() => new Set<string>())
    await pruneFolder('page', 'images', keep)
    expect(keep).not.toHaveBeenCalled()
  })

  it('does nothing when the folder does not exist', async () => {
    vi.mocked(readDir).mockRejectedValue(new Error('missing'))
    const keep = vi.fn(() => new Set<string>())
    await pruneFolder('page', 'images', keep)
    expect(keep).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('leaves subfolders alone', async () => {
    vi.mocked(readDir).mockResolvedValue([{ name: 'sub', isFile: false, isDirectory: true, isSymlink: false }])
    await pruneFolder('page', 'images', () => new Set())
    expect(remove).not.toHaveBeenCalled()
  })

  it('carries on past a file it cannot delete', async () => {
    folderWith('locked.jpg', 'unused.jpg')
    vi.mocked(remove).mockImplementationOnce(async () => {
      throw new Error('locked')
    })
    await pruneFolder('page', 'images', () => new Set())
    expect(remove).toHaveBeenCalledWith(`${DIR}/unused.jpg`)
  })
})
