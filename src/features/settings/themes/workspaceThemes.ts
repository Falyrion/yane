import { readDir, readTextFile, watch } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { invoke } from '@tauri-apps/api/core'
import { getNotesRoot, WORKSPACE_DIRNAME } from '@/features/workspace'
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

const themesFolder = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'themes')

// Every theme in the folder, by name. Empty outside Tauri and when there's no folder yet.
// A file that can't be read is left out.
export async function readWorkspaceThemes(): Promise<WorkspaceTheme[]> {
  if (!isTauri()) return []

  const folder = await themesFolder()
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

// Calls back (debounced) when anything in the themes folder changes, also when the folder
// itself is created or removed. Returns what stops it. Does nothing outside Tauri.
//
// Only an existing folder can be watched and the themes folder may not exist yet, so the
// workspace's .yane folder (which always does) is watched, and only changes under
// themes/ count.
export async function watchWorkspaceThemes(callback: () => void): Promise<() => void> {
  if (!isTauri()) return () => {}
  const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const folder = normalize(await themesFolder())
  const isThemesPath = (path: string) => {
    const p = normalize(path)
    return p === folder || p.startsWith(`${folder}/`)
  }
  return watch(
    await join(getNotesRoot(), WORKSPACE_DIRNAME),
    (event) => { if (event.paths.some(isThemesPath)) callback() },
    { recursive: true, delayMs: 150 },
  )
}

// Opens the themes folder in Explorer / Finder, creating it first if needed.
export async function openThemesFolder(): Promise<void> {
  if (!isTauri()) return
  await invoke('open_themes_folder', { path: await themesFolder() })
}
