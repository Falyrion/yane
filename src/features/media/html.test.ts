import { beforeEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ tauri: true }))

vi.mock('@/shared/platform', () => ({ isTauri: () => platform.tauri }))
vi.mock('@/features/workspace', () => ({ getNotesRoot: () => 'root' }))
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }))
vi.mock('@tauri-apps/plugin-fs', () => ({ mkdir: vi.fn(), readTextFile: vi.fn(), writeFile: vi.fn() }))
vi.mock('@/features/media/pruneFolder', () => ({ pruneFolder: vi.fn() }))

import { mkdir, readTextFile, writeFile } from '@tauri-apps/plugin-fs'
import { pruneFolder } from '@/features/media/pruneFolder'
import { isHtmlFile, isStoredHtmlRef, pruneHtml, readHtml, saveHtml } from './html'

const DIR = 'root/notes/page/html'

beforeEach(() => {
  platform.tauri = true
  vi.mocked(mkdir).mockReset()
  vi.mocked(writeFile).mockReset()
  vi.mocked(readTextFile).mockReset()
  vi.mocked(pruneFolder).mockReset()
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
  it('accepts a page-local file name', () => {
    expect(isStoredHtmlRef('0b6c.html')).toBe(true)
  })

  it('rejects empty values, non-strings and external URLs', () => {
    for (const src of ['', null, undefined, 42, 'blob:http://localhost/x', 'data:text/html,hi', 'https://example.com/a.html']) {
      expect(isStoredHtmlRef(src)).toBe(false)
    }
  })
})

describe('saveHtml', () => {
  it('copies the bytes into the page html/ folder under a fresh uuid', async () => {
    const bytes = new TextEncoder().encode('<p>hi</p>')
    const name = await saveHtml(new File([bytes], 'Block.htm', { type: 'text/html' }), 'page')

    expect(name).toMatch(/^[0-9a-f-]{36}\.html$/)
    expect(mkdir).toHaveBeenCalledWith(DIR, { recursive: true })
    expect(writeFile).toHaveBeenCalledWith(`${DIR}/${name}`, bytes)
  })

  it('gives each save its own name', async () => {
    const file = new File(['<p>hi</p>'], 'a.html')
    expect(await saveHtml(file, 'page')).not.toBe(await saveHtml(file, 'page'))
  })

  it('falls back to a blob URL outside Tauri, writing nothing', async () => {
    platform.tauri = false
    const createObjectURL = vi.fn(() => 'blob:http://localhost/x')
    vi.stubGlobal('URL', { createObjectURL })

    expect(await saveHtml(new File(['<p>hi</p>'], 'a.html'), 'page')).toBe('blob:http://localhost/x')
    expect(writeFile).not.toHaveBeenCalled()

    vi.unstubAllGlobals()
  })
})

describe('readHtml', () => {
  it('reads the stored file of the page', async () => {
    vi.mocked(readTextFile).mockResolvedValue('<p>hi</p>')
    expect(await readHtml('a.html', 'page')).toBe('<p>hi</p>')
    expect(readTextFile).toHaveBeenCalledWith(`${DIR}/a.html`)
  })

  it('passes on a missing file as an error', async () => {
    vi.mocked(readTextFile).mockRejectedValue(new Error('not found'))
    await expect(readHtml('a.html', 'page')).rejects.toThrow('not found')
  })

  it('throws for a ref that is not a stored file', async () => {
    await expect(readHtml('blob:http://localhost/x', 'page')).rejects.toThrow()
    expect(readTextFile).not.toHaveBeenCalled()
  })
})

describe('pruneHtml', () => {
  it('prunes the page html/ folder', async () => {
    const keep = () => new Set(['a.html'])
    await pruneHtml('page', keep)
    expect(pruneFolder).toHaveBeenCalledWith('page', 'html', keep)
  })
})
