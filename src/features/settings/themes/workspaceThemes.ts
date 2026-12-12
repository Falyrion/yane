import { readDir, readTextFile } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { appFolderPath, openAppFolder, watchAppFolder } from '@/features/workspace'
import { isTauri } from '@/shared/platform'
import type { Theme } from '../model/types'
import type { ThemeEntry } from './builtInThemes'
import { customThemeId, isThemeFileName, themeDetails, themeName } from './themeFile'

// The themes in the workspace's <root>/.yane/themes/ folder. Only the folder's own
// .css files are themes; subfolders are left for a theme's fonts and images.

export interface WorkspaceTheme extends ThemeEntry {
  id: Theme
  fileName: string
}

// Every theme in the folder, by name. Empty outside Tauri and when there's no folder yet.
// A file that can't be read is left out.
export async function readWorkspaceThemes(): Promise<WorkspaceTheme[]> {
  if (!isTauri()) return []

  const folder = await appFolderPath('themes')
  let entries
  try {
    entries = await readDir(folder)
  } catch {
    return [] // No themes folder yet.
  }

  const themes = await Promise.all(
    entries
      .filter((entry) => entry.isFile && isThemeFileName(entry.name))
      .map(async (entry): Promise<WorkspaceTheme | null> => {
        try {
          const css = await readTextFile(await join(folder, entry.name))
          return {
            id: customThemeId(entry.name),
            fileName: entry.name,
            name: themeName(css, entry.name),
            details: themeDetails(css),
            css,
          }
        } catch (err) {
          console.warn(`[themes] couldn't read ${entry.name}:`, err)
          return null
        }
      }),
  )
  return themes
    .filter((theme): theme is WorkspaceTheme => theme !== null)
    .sort((a, b) => a.name.localeCompare(b.name) || a.fileName.localeCompare(b.fileName))
}

// Calls back when anything in the themes folder changes. Returns what stops it.
export function watchWorkspaceThemes(callback: () => void): Promise<() => void> {
  return watchAppFolder('themes', callback)
}

// Opens the themes folder in Explorer / Finder, creating it first if needed.
export function openThemesFolder(): Promise<void> {
  return openAppFolder('themes')
}
