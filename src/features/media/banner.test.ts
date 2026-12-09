import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/shared/platform', () => ({ isTauri: () => true }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root' }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (path: string) => `asset://${path}` }))
vi.mock('@tauri-apps/plugin-fs', () => ({ readDir: vi.fn(), remove: vi.fn(), rename: vi.fn(), writeFile: vi.fn() }))
vi.mock('@/features/media/images', () => ({ prepareImage: vi.fn() }))

import { readDir, remove, rename, writeFile } from '@tauri-apps/plugin-fs'
import { prepareImage } from '@/features/media/images'
import { cleanUpBannerFiles, isBannerFile, removeBanner, resolveBannerSrc, saveBanner } from './banner'

const DIR = 'root/notes/page'
const entry = (name: string) => ({ name, isFile: true, isDirectory: false, isSymlink: false })

// The page folder on a fake disk: writes, renames and removes change what it holds.
let files: Set<string>
const name = (path: unknown) => String(path).split('/').pop()!

beforeEach(() => {
  files = new Set(['meta.json', 'content.json'])
  vi.mocked(readDir).mockReset().mockImplementation(async () => [...files].map(entry))
  vi.mocked(remove).mockReset().mockImplementation(async (path) => { files.delete(name(path)) })
  vi.mocked(writeFile).mockReset().mockImplementation(async (path) => { files.add(name(path)) })
  vi.mocked(rename).mockReset().mockImplementation(async (from, to) => {
    files.delete(name(from))
    files.add(name(to))
  })
  vi.mocked(prepareImage).mockReset().mockResolvedValue({ bytes: new Uint8Array([1]), ext: 'webp' })
})

const png = () => new File([new Uint8Array([1])], 'cover.png', { type: 'image/png' })

describe('isBannerFile', () => {
  it('takes raster images and GIFs, not SVG', () => {
    expect(isBannerFile(png())).toBe(true)
    expect(isBannerFile(new File([], 'a.avif', { type: 'image/avif' }))).toBe(true)
    expect(isBannerFile(new File([], 'a.gif', { type: 'image/gif' }))).toBe(true)
    expect(isBannerFile(new File([], 'a.svg', { type: 'image/svg+xml' }))).toBe(false)
    expect(isBannerFile(new File([], 'a.txt', { type: 'text/plain' }))).toBe(false)
  })
})

describe('saveBanner', () => {
  it('stages the image, commits it, then deletes the old banner', async () => {
    files.add('banner.png')
    const commit = vi.fn(async () => {
      // meta.json is written once the new file is in place, and before the old one goes.
      expect(files).toContain('banner.webp')
      expect(files).toContain('banner.png')
      return true
    })

    expect(await saveBanner(png(), 'page', commit)).toBe('banner.webp')
    expect(writeFile).toHaveBeenCalledWith(`${DIR}/banner.webp.tmp`, expect.any(Uint8Array))
    expect(rename).toHaveBeenCalledWith(`${DIR}/banner.webp.tmp`, `${DIR}/banner.webp`)
    expect(commit).toHaveBeenCalledWith('banner.webp')
    expect([...files].sort()).toEqual(['banner.webp', 'content.json', 'meta.json'])
  })

  it('keeps the old banner when meta.json could not be written', async () => {
    files.add('banner.png')
    expect(await saveBanner(png(), 'page', async () => false)).toBeNull()
    expect(files).toContain('banner.png')
  })

  it('changes the URL with every save', async () => {
    const before = await resolveBannerSrc('page', 'banner.webp')
    await saveBanner(png(), 'page', async () => true)
    const after = await resolveBannerSrc('page', 'banner.webp')
    expect(after).not.toBe(before)
    expect(after.startsWith(`asset://${DIR}/banner.webp?v=`)).toBe(true)
  })
})

describe('removeBanner', () => {
  it('deletes the files only once meta.json is written', async () => {
    files.add('banner.webp')
    expect(await removeBanner('page', async () => false)).toBe(false)
    expect(files).toContain('banner.webp')

    expect(await removeBanner('page', async () => true)).toBe(true)
    expect([...files].sort()).toEqual(['content.json', 'meta.json'])
  })
})

describe('cleanUpBannerFiles', () => {
  it('deletes banner files meta.json does not name, and nothing else', async () => {
    files.add('banner.webp').add('banner.png').add('banner.gif.tmp')
    await cleanUpBannerFiles('page', 'banner.webp')
    expect([...files].sort()).toEqual(['banner.webp', 'content.json', 'meta.json'])
  })

  it('leaves a page alone while its banner is being saved', async () => {
    files.add('banner.png')
    let finishCommit!: (ok: boolean) => void
    const saving = saveBanner(png(), 'page', () => new Promise((resolve) => { finishCommit = resolve }))
    await vi.waitFor(() => expect(finishCommit).toBeDefined())

    // A load reads meta.json from before the save, which doesn't name the new file yet.
    await cleanUpBannerFiles('page', 'banner.png')
    expect(files).toContain('banner.webp')

    finishCommit(true)
    await saving
  })
})
