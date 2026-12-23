import { describe, expect, it } from 'vitest'
import { splitMediaName } from './mediaName'

const UUID = '00000000-0000-4000-8000-000000000001'

describe('splitMediaName', () => {
  it('splits a media file name into its uuid and extension', () => {
    expect(splitMediaName(`${UUID}.webp`)).toEqual({ uuid: UUID, ext: 'webp' })
  })

  it('refuses anything else', () => {
    const names = [
      'banner.webp', UUID, `${UUID}.WEBP`, `${UUID}.web/p`, `${UUID}.tar.gz`, `${UUID}.toolongext`,
      `x${UUID}.webp`, 'ABCDEF00-0000-4000-8000-000000000001.webp', '../x.webp', '',
    ]
    for (const name of names) expect(splitMediaName(name), name).toBeNull()
  })
})
