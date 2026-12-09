import { readDir, remove } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { getNotesRoot } from '@/features/workspace'
import { isTauri } from '@/shared/platform'

// Garbage-collects one of a page's asset folders: deletes the files in
// notes/<pageUuid>/<folder>/ that `keep` doesn't name, and the folder itself once it's
// empty. Nothing else in the app deletes a page's assets while it's open, so undo can
// bring back a just-deleted item, and callers only run this when a page is loaded or
// left, by which point its undo history is gone.
//
// `keep` only runs when there are files to judge, since working it out can mean
// walking a large page. If it throws, nothing is deleted: a list that couldn't be
// worked out must never read as "nothing is used". Best-effort otherwise, so a missing
// folder or a locked file never interrupts navigation.
export async function pruneFolder(pageUuid: string, folder: string, keep: () => Set<string>): Promise<void> {
  if (!isTauri()) return

  const dir = await join(getNotesRoot(), 'notes', pageUuid, folder)
  let entries
  try {
    entries = await readDir(dir)
  } catch {
    return // the folder doesn't exist yet, so there's nothing to prune
  }

  if (entries.length > 0) {
    let kept: Set<string>
    try {
      kept = keep()
    } catch (error) {
      console.error(`[media] kept ${folder}/ of ${pageUuid} as it was:`, error)
      return
    }
    for (const entry of entries) {
      if (!entry.isFile || kept.has(entry.name)) continue
      try {
        await remove(await join(dir, entry.name))
      } catch {
        // Already gone or momentarily locked. It goes next time.
      }
    }
  }

  // remove() throws on a folder with files left in it, so this only drops an empty one.
  try {
    if ((await readDir(dir)).length === 0) await remove(dir)
  } catch {
    // Still has files, or is already gone.
  }
}
