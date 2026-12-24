import { exists, watch } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/platform'
import { showDesktopOnly } from '@/shared/platform/desktopOnly'
import { getNotesRoot } from './notesRoot'

// The folders at the workspace's root that users put their own files in. Either may not
// exist yet. open_app_folder (src-tauri/src/lib.rs) opens only the ones it lists.
export type AppFolder = 'themes' | 'templates'

// The path of <root>/<name>.
export function appFolderPath(name: AppFolder): Promise<string> {
  return join(getNotesRoot(), name)
}

const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

// Calls back (debounced) when anything in the folder changes, also when the folder itself
// is created, removed or renamed. Returns what stops it. Does nothing outside Tauri.
//
// Two watchers: one on the workspace root, without its subfolders, which sees the folder
// come and go, and one on the folder's contents while it exists. Watching the whole root
// would also see every save of a page and of the database, only to ignore them.
export async function watchAppFolder(name: AppFolder, callback: () => void): Promise<() => void> {
  if (!isTauri()) return () => {}
  const root = getNotesRoot()
  const folderPath = await appFolderPath(name)
  const folder = normalize(folderPath)

  let stopped = false
  let stopContents: (() => void) | null = null

  // (Re)starts the watcher on the folder's contents, if the folder is there. One run at a
  // time, as the folder may come and go quickly.
  let restarting = Promise.resolve()
  const watchContents = () => {
    restarting = restarting.then(async () => {
      stopContents?.()
      stopContents = null
      if (stopped || !(await exists(folderPath))) return
      const stop = await watch(folderPath, callback, { recursive: true, delayMs: 150 })
      if (stopped) stop()
      else stopContents = stop
    }).catch((err) => console.error(`[workspace] failed to watch the ${name} folder:`, err))
  }

  const stopRoot = await watch(
    root,
    (event) => {
      if (!event.paths.some((path) => normalize(path) === folder)) return
      watchContents()
      callback()
    },
    { recursive: false, delayMs: 150 },
  )
  watchContents()
  await restarting

  return () => {
    stopped = true
    stopRoot()
    stopContents?.()
  }
}

// Opens the folder in Explorer / Finder, creating it first if needed. Outside Tauri it
// only says that this is a desktop app feature (see shared/platform/desktopOnly.ts).
export async function openAppFolder(name: AppFolder): Promise<void> {
  if (!isTauri()) {
    showDesktopOnly()
    return
  }
  await invoke('open_app_folder', { path: await appFolderPath(name) })
}

// Opens the workspace's root folder in Explorer / Finder. Outside Tauri like openAppFolder.
export async function openWorkspaceFolder(): Promise<void> {
  if (!isTauri()) {
    showDesktopOnly()
    return
  }
  await invoke('open_workspace_folder', { path: getNotesRoot() })
}
