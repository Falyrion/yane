import { describe, expect, it } from 'vitest'
import baseCss from '@/shared/styles/themes/base.css?raw'
import { BUILT_IN_THEMES } from './builtInThemes'
import { buildTokenReference, declaredTokens } from './tokenReference'

const baseTokens = declaredTokens(baseCss)

// The example themes in the docs, by file name.
const examples = import.meta.glob<string>('../../../../docs/themes/examples/*.css', { query: '?raw', import: 'default', eager: true })

describe('the token reference', () => {
  // After changing base.css, run `npx vitest run -u` to write the file again.
  it('matches base.css', async () => {
    await expect(buildTokenReference(baseCss)).toMatchFileSnapshot('../../../../docs/themes/token_reference.md')
  })

  it('lists every token', () => {
    const reference = buildTokenReference(baseCss)
    for (const name of baseTokens.keys()) expect(reference).toContain(`| \`${name}\` |`)
  })
})

describe('theme files', () => {
  const themes = [
    ...BUILT_IN_THEMES,
    ...Object.entries(examples).map(([path, css]) => ({ id: path.split('/').pop()!, css })),
  ]

  it('include the examples in the docs', () => {
    expect(Object.keys(examples).length).toBeGreaterThan(0)
  })

  // A misspelled token does nothing, silently. Every theme the app ships, and the example
  // in the docs, may only set tokens base.css has.
  it.each(themes.map((theme) => [theme.id, theme.css]))('%s sets only tokens base.css has', (_id, css) => {
    const unknown = [...declaredTokens(css).keys()].filter((name) => !baseTokens.has(name))
    expect(unknown).toEqual([])
  })
})
