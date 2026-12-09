import type { Theme } from '../model/types'

// The theme file format. A theme is one .css file that starts with a comment naming it
// and sets tokens on :root:
//
//   /*
//    * @name Solarized Dark
//    * @author Jane Doe
//    * @description Ethan Schoonover's palette, on dark
//    * @version 1.2
//    * @url https://github.com/jane/solarized-theme
//    */
//   :root { --color-accent: #268bd2; }
//
// Every field but @name is optional and only shown in Settings when set. A field's value
// runs to the end of its line (or to the next field on the same line). The built-in themes
// (shared/styles/themes/) and the ones in a workspace's .yane/themes/ folder use the
// same format. docs/themes/README.md has the details.

export interface ThemeDetails {
  author?: string
  description?: string
  version?: string
  url?: string // only an http(s) address, so a theme can't make the app open anything else
}

interface ThemeHeader extends ThemeDetails {
  name?: string
}

const FIELDS = ['name', 'author', 'description', 'version', 'url'] as const

// A workspace theme is saved in settings.json as this prefix and its file name.
const CUSTOM_PREFIX = 'custom:'

export function isThemeFileName(fileName: string): boolean {
  return /\.css$/i.test(fileName) && fileName.length > '.css'.length
}

export function customThemeId(fileName: string): Theme {
  return `${CUSTOM_PREFIX}${fileName}`
}

// The file name in a workspace theme's id, or null for a built-in theme.
export function themeFileName(id: Theme): string | null {
  return id.startsWith(CUSTOM_PREFIX) ? id.slice(CUSTOM_PREFIX.length) : null
}

// The fields in the comment the file starts with. Only the first of each counts; empty
// ones are left out, and so is a `url` that isn't an http(s) address.
function readHeader(css: string): ThemeHeader {
  const comment = css.replace(/^﻿/, '').trimStart().match(/^\/\*([\s\S]*?)\*\//)
  if (!comment) return {}

  const header: ThemeHeader = {}
  const field = FIELDS.join('|')
  const pattern = new RegExp(`@(${field})[ \\t]+(.*?)(?=[ \\t]+@(?:${field})\\b|\\r?\\n|$)`, 'g')
  for (const [, key, raw] of comment[1].matchAll(pattern)) {
    const value = raw.replace(/\s*\*+$/, '').trim() // a trailing "*" from a boxed comment
    const name = key as (typeof FIELDS)[number]
    if (!value || header[name] !== undefined) continue
    if (name === 'url' && !isWebAddress(value)) continue
    header[name] = value
  }
  return header
}

function isWebAddress(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

// The `@name` in the comment the file starts with, or null if it has none.
export function themeNameFromCss(css: string): string | null {
  return readHeader(css).name ?? null
}

// What Settings shows for a theme file: its `@name`, else the file name without `.css`.
export function themeName(css: string, fileName: string): string {
  return themeNameFromCss(css) ?? fileName.replace(/\.css$/i, '')
}

// The optional fields: author, description, version and url. Only the ones that are set.
export function themeDetails(css: string): ThemeDetails {
  const { author, description, version, url } = readHeader(css)
  return {
    ...(author && { author }),
    ...(description && { description }),
    ...(version && { version }),
    ...(url && { url }),
  }
}
