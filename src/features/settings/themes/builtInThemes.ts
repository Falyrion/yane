import dark from '@/shared/styles/themes/dark.css?raw'
import light from '@/shared/styles/themes/light.css?raw'
import type { BuiltInThemeId, Theme } from '../model/types'
import { themeDetails, themeFileName, themeName, type ThemeDetails } from './themeFile'

// The themes that come with the app. They are theme files like the ones a workspace can
// have, imported as text and put into the page the same way (activeThemeSheet), so only
// the active one is in the page. base.css, which every theme builds on, is a normal
// stylesheet and always loaded (main.ts).

export interface ThemeEntry {
  id: string
  name: string
  details: ThemeDetails // author, description, version, url: only the ones the file sets
  css: string
}

export interface BuiltInTheme extends ThemeEntry {
  id: BuiltInThemeId
}

const files: Record<BuiltInThemeId, string> = {
  dark,
  light,
}

// In the order Settings lists them.
export const BUILT_IN_THEMES: BuiltInTheme[] = (Object.keys(files) as BuiltInThemeId[]).map((id) => ({
  id,
  name: themeName(files[id], id),
  details: themeDetails(files[id]),
  css: files[id],
}))

export function builtInTheme(id: string): BuiltInTheme | undefined {
  return BUILT_IN_THEMES.find((theme) => theme.id === id)
}

// The theme a saved setting names. A workspace theme (`custom:…`) is kept even if its file
// is gone (Settings says so). A built-in id this version doesn't have becomes the first
// theme, Dark.
export function savedTheme(value: unknown): Theme {
  if (typeof value === 'string' && (builtInTheme(value) || themeFileName(value as Theme))) return value as Theme
  return BUILT_IN_THEMES[0].id
}
