import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/path', () => ({
  downloadDir: vi.fn(),
  join: async (...parts: string[]) => parts.join('/'),
}))
vi.mock('@/shared/platform/reveal', () => ({ revealInExplorer: vi.fn() }))

import { save } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { downloadDir } from '@tauri-apps/api/path'
import { revealInExplorer } from '@/shared/platform/reveal'
import { saveMarkdownExport } from './exportMarkdown'
import type { MarkdownExport } from './model/markdownExport'

const IMG = '00000000-0000-4000-8000-00000000000a.webp'
const exported: MarkdownExport = { text: `# Plan\n\n![](./images/${IMG})\n`, files: [{ kind: 'image', name: IMG }] }

beforeEach(() => {
  vi.mocked(save).mockReset().mockResolvedValue('out/Plan.md')
  vi.mocked(invoke).mockReset().mockResolvedValue([])
  vi.mocked(downloadDir).mockReset().mockResolvedValue('downloads')
  vi.mocked(revealInExplorer).mockReset().mockResolvedValue()
})

describe('saveMarkdownExport', () => {
  it('asks where to save, starting in Downloads, writes it there and reveals it', async () => {
    expect(await saveMarkdownExport('Plan.md', exported)).toBe(true)
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      defaultPath: 'downloads/Plan.md',
      filters: [expect.objectContaining({ extensions: ['md', 'markdown'] })],
    }))
    expect(invoke).toHaveBeenCalledExactlyOnceWith('export_markdown', { path: 'out/Plan.md', text: exported.text, files: exported.files })
    expect(revealInExplorer).toHaveBeenCalledExactlyOnceWith('out/Plan.md')
  })

  it('suggests the bare name where there is no Downloads folder', async () => {
    vi.mocked(downloadDir).mockRejectedValueOnce(new Error('unknown'))
    await saveMarkdownExport('Plan.md', exported)
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: 'Plan.md' }))
  })

  it('writes nothing when the dialog is cancelled', async () => {
    vi.mocked(save).mockResolvedValueOnce(null)
    expect(await saveMarkdownExport('Plan.md', exported)).toBe(false)
    expect(invoke).not.toHaveBeenCalled()
    expect(revealInExplorer).not.toHaveBeenCalled()
  })

  it('warns about files left out, and throws when the file could not be written', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
    vi.mocked(invoke).mockResolvedValueOnce([IMG])
    expect(await saveMarkdownExport('Plan.md', exported)).toBe(true)
    expect(warn).toHaveBeenCalledWith(expect.any(String), [IMG])

    vi.mocked(invoke).mockRejectedValueOnce(new Error('disk full'))
    vi.mocked(revealInExplorer).mockClear()
    await expect(saveMarkdownExport('Plan.md', exported)).rejects.toThrow('disk full')
    expect(revealInExplorer).not.toHaveBeenCalled()
  })

  it('counts as saved when the OS will not reveal the file', async () => {
    vi.mocked(revealInExplorer).mockRejectedValueOnce(new Error('refused'))
    expect(await saveMarkdownExport('Plan.md', exported)).toBe(true)
  })
})
