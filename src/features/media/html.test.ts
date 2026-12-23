import { beforeEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ tauri: true }))

vi.mock('@/shared/platform', () => ({ isTauri: () => platform.tauri }))
vi.mock('@tauri-apps/plugin-fs', () => ({ readTextFile: vi.fn() }))
vi.mock('@/features/media/mediaFiles', () => ({
  mediaPath: async (kind: string, name: string) => `root/media/${kind}/${name}`,
  mediaUrl: vi.fn(),
  storeMedia: vi.fn(),
}))

import { readTextFile } from '@tauri-apps/plugin-fs'
import { mediaUrl, storeMedia } from '@/features/media/mediaFiles'
import { isHtmlFile, isStoredHtmlRef, readHtml, saveHtml } from './html'

beforeEach(() => {
  platform.tauri = true
  vi.mocked(readTextFile).mockReset()
  vi.mocked(mediaUrl).mockReset()
  vi.mocked(storeMedia).mockReset().mockResolvedValue('stored.html')
})

describe('isHtmlFile', () => {
  it('takes HTML by type or by extension', () => {
    expect(isHtmlFile(new File([], 'block.html', { type: 'text/html' }))).toBe(true)
    expect(isHtmlFile(new File([], 'block.HTM'))).toBe(true)
    expect(isHtmlFile(new File([], 'block.html'))).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isHtmlFile(new File([], 'block.txt', { type: 'text/plain' }))).toBe(false)
    expect(isHtmlFile(new File([], 'block.xhtml'))).toBe(false)
    expect(isHtmlFile(new File([], 'html'))).toBe(false)
  })
})

describe('isStoredHtmlRef', () => {
  it('accepts a stored file name', () => {
    expect(isStoredHtmlRef('0b6c.html')).toBe(true)
  })

  it('rejects empty values, non-strings and external URLs', () => {
    for (const src of ['', null, undefined, 42, 'blob:http://localhost/x', 'data:text/html,hi', 'https://example.com/a.html']) {
      expect(isStoredHtmlRef(src)).toBe(false)
    }
  })
})

describe('saveHtml', () => {
  it('stores the bytes as they are, as an HTML media file', async () => {
    const bytes = new TextEncoder().encode('<p>hi</p>')
    expect(await saveHtml(new File([bytes], 'Block.htm', { type: 'text/html' }))).toBe('stored.html')
    expect(storeMedia).toHaveBeenCalledWith('html', bytes, 'html', 'text/html')
  })
})

describe('readHtml', () => {
  it('reads the stored file from media/html/', async () => {
    vi.mocked(readTextFile).mockResolvedValue('<p>hi</p>')
    expect(await readHtml('a.html')).toBe('<p>hi</p>')
    expect(readTextFile).toHaveBeenCalledWith('root/media/html/a.html')
  })

  it('passes on a missing file as an error', async () => {
    vi.mocked(readTextFile).mockRejectedValue(new Error('not found'))
    await expect(readHtml('a.html')).rejects.toThrow('not found')
  })

  it('throws for a ref that is not a stored file', async () => {
    await expect(readHtml('blob:http://localhost/x')).rejects.toThrow()
    expect(readTextFile).not.toHaveBeenCalled()
  })

  it('reads the session copy outside Tauri, and throws for one it does not have', async () => {
    platform.tauri = false
    const fetch = vi.fn(async () => new Response('<p>demo</p>'))
    vi.stubGlobal('fetch', fetch)

    vi.mocked(mediaUrl).mockResolvedValueOnce('blob:http://localhost/x')
    expect(await readHtml('a.html')).toBe('<p>demo</p>')
    expect(fetch).toHaveBeenCalledWith('blob:http://localhost/x')

    vi.mocked(mediaUrl).mockResolvedValueOnce('')
    await expect(readHtml('b.html')).rejects.toThrow()

    vi.unstubAllGlobals()
  })
})
