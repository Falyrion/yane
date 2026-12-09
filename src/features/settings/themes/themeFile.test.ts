import { describe, expect, it } from 'vitest'
import { customThemeId, isThemeFileName, themeDetails, themeFileName, themeName, themeNameFromCss } from './themeFile'
import { BUILT_IN_THEMES, savedTheme } from './builtInThemes'

describe('theme file names and ids', () => {
  it('counts only .css files as themes', () => {
    expect(isThemeFileName('solarized.css')).toBe(true)
    expect(isThemeFileName('Solarized.CSS')).toBe(true)
    expect(isThemeFileName('.css')).toBe(false)
    expect(isThemeFileName('notes.md')).toBe(false)
    expect(isThemeFileName('theme.css.bak')).toBe(false)
  })

  it('turns a file name into an id and back', () => {
    const id = customThemeId('solarized dark.css')
    expect(id).toBe('custom:solarized dark.css')
    expect(themeFileName(id)).toBe('solarized dark.css')
  })

  it('has no file name for a built-in theme', () => {
    expect(themeFileName('dark')).toBeNull()
  })
})

describe('theme names', () => {
  it('reads @name from the comment the file starts with', () => {
    expect(themeNameFromCss('/* @name Solarized Dark */\n:root {}')).toBe('Solarized Dark')
  })

  it('reads @name from a longer comment, with leading space and a byte order mark', () => {
    const css = '﻿\n  /*\n * @name   Paper Light  \n * @author Someone\n */\n:root {}'
    expect(themeNameFromCss(css)).toBe('Paper Light')
  })

  it('ignores @name outside the first comment', () => {
    expect(themeNameFromCss(':root {}\n/* @name Late */')).toBeNull()
    expect(themeNameFromCss('/* A theme */\n/* @name Second */')).toBeNull()
  })

  it('ignores an empty @name', () => {
    expect(themeNameFromCss('/* @name */')).toBeNull()
  })

  it('falls back to the file name without .css', () => {
    expect(themeName(':root {}', 'my-theme.css')).toBe('my-theme')
    expect(themeName('/* @name Mine */', 'my-theme.css')).toBe('Mine')
  })
})

describe('theme details', () => {
  const header = [
    '/*',
    ' * @name Solarized Dark',
    ' * @author Jane Doe <jane@example.com>',
    ' * @description Calm blues on a deep teal',
    ' * @version 1.2.0',
    ' * @url https://github.com/jane/solarized-theme',
    ' */',
    ':root {}',
  ].join('\n')

  it('reads every field', () => {
    expect(themeNameFromCss(header)).toBe('Solarized Dark')
    expect(themeDetails(header)).toEqual({
      author: 'Jane Doe <jane@example.com>',
      description: 'Calm blues on a deep teal',
      version: '1.2.0',
      url: 'https://github.com/jane/solarized-theme',
    })
  })

  it('reads several fields on one line', () => {
    const css = '/* @name Mini @author Jane @version 2 */'
    expect(themeNameFromCss(css)).toBe('Mini')
    expect(themeDetails(css)).toEqual({ author: 'Jane', version: '2' })
  })

  it('leaves out fields that aren\'t set or are empty', () => {
    expect(themeDetails('/* @name Plain */')).toEqual({})
    expect(themeDetails('/* @name Plain\n@author\n@version   */')).toEqual({})
    expect(themeDetails(':root {}')).toEqual({})
  })

  it('keeps the first of a field that appears twice', () => {
    expect(themeDetails('/*\n@version 1\n@version 2\n*/')).toEqual({ version: '1' })
  })

  it('drops a trailing star from a boxed comment', () => {
    expect(themeDetails('/***********\n * @author Jane *\n ***********/')).toEqual({ author: 'Jane' })
  })

  it('only takes an http(s) address as url', () => {
    expect(themeDetails('/* @url http://example.com/theme */')).toEqual({ url: 'http://example.com/theme' })
    expect(themeDetails('/* @url javascript:alert(1) */')).toEqual({})
    expect(themeDetails('/* @url file:///C:/Windows */')).toEqual({})
    expect(themeDetails('/* @url github.com/jane/theme */')).toEqual({})
  })

  it('ignores fields outside the first comment', () => {
    expect(themeDetails('/* @name A */\n/* @author Late */')).toEqual({})
  })
})

describe('built-in themes', () => {
  it('are theme files with a name', () => {
    expect(BUILT_IN_THEMES.map((theme) => [theme.id, theme.name])).toEqual([
      ['dark', 'Dark'],
      ['light', 'Light'],
    ])
  })

  it('keep a saved built-in or workspace theme', () => {
    expect(savedTheme('light')).toBe('light')
    expect(savedTheme('custom:gone.css')).toBe('custom:gone.css')
  })

  it('turn a saved theme this version doesn\'t have into Dark', () => {
    expect(savedTheme('some-removed-theme')).toBe('dark')
    expect(savedTheme(undefined)).toBe('dark')
    expect(savedTheme(42)).toBe('dark')
  })

  it('set their tokens on :root, not on a [data-theme] selector', () => {
    for (const theme of BUILT_IN_THEMES) {
      expect(theme.css).toContain(':root {')
      expect(theme.css).not.toContain('[data-theme')
    }
  })
})
