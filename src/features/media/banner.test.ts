import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/media/images', () => ({ prepareImage: vi.fn() }))
vi.mock('@/features/media/mediaFiles', () => ({ storeMedia: vi.fn(), mediaUrl: vi.fn() }))

import { prepareImage } from '@/features/media/images'
import { mediaUrl, storeMedia } from '@/features/media/mediaFiles'
import { isBannerFile, resolveBannerSrc, saveBanner } from './banner'

const png = () => new File([new Uint8Array([1])], 'cover.png', { type: 'image/png' })

beforeEach(() => {
  vi.mocked(prepareImage).mockReset().mockResolvedValue({ bytes: new Uint8Array([7]), ext: 'webp' })
  vi.mocked(storeMedia).mockReset().mockResolvedValue('stored.webp')
  vi.mocked(mediaUrl).mockReset().mockResolvedValue('asset://banner')
})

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
  it('stores the prepared image as an image and returns its name', async () => {
    expect(await saveBanner(png())).toBe('stored.webp')
    expect(storeMedia).toHaveBeenCalledWith('image', new Uint8Array([7]), 'webp', 'image/png')
  })

  it('passes on a failure to store it', async () => {
    vi.mocked(storeMedia).mockRejectedValueOnce(new Error('disk full'))
    await expect(saveBanner(png())).rejects.toThrow('disk full')
  })
})

describe('resolveBannerSrc', () => {
  it('resolves the file in media/images/', async () => {
    expect(await resolveBannerSrc('stored.webp')).toBe('asset://banner')
    expect(mediaUrl).toHaveBeenCalledWith('image', 'stored.webp')
  })
})
