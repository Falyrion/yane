import { watch } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/platform'
import { showDesktopOnly } from '@/shared/desktopOnly'
import { getNotesRoot, WORKSPACE_DIRNAME } from './notesRoot'

// The folders in the workspace's .yane/ folder that users put their own files in. Either
// may not exist yet. open_app_folder (src-tauri/src/lib.rs) opens only the ones it lists.
export type AppFolder = 'themes' | 'templates'

// The path of <root>/.yane/<name>.
export function appFolderPath(name: AppFolder): Promise<string> {
  return join(getNotesRoot(), WORKSPACE_DIRNAME, name)
}

// Calls back (debounced) when anything in the folder changes, also when the folder itself
// is created or removed. Returns what stops it. Does nothing outside Tauri.
//
// Only an existing folder can be watched and this one may not exist yet, so the
// workspace's .yane folder (which always does) is watched, and only changes under
// <name>/ count.
export async function watchAppFolder(name: AppFolder, callback: () => void): Promise<() => void> {
  if (!isTauri()) return () => {}
  const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const folder = normalize(await appFolderPath(name))
  const isInFolder = (path: string) => {
    const p = normalize(path)
    return p === folder || p.startsWith(`${folder}/`)
  }
  return watch(
    await join(getNotesRoot(), WORKSPACE_DIRNAME),
    (event) => { if (event.paths.some(isInFolder)) callback() },
    { recursive: true, delayMs: 150 },
  )
}

// Opens the folder in Explorer / Finder, creating it first if needed. Outside Tauri it
// only says that this is a desktop app feature (see shared/desktopOnly.ts).
export async function openAppFolder(name: AppFolder): Promise<void> {
  if (!isTauri()) {
    showDesktopOnly()
    return
  }
  await invoke('open_app_folder', { path: await appFolderPath(name) })
}
