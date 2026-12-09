import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { getNotesRoot, WORKSPACE_DIRNAME } from '@/features/workspace'
import { isTauri } from '@/shared/platform'
import type { AppSettings } from '@/features/settings/model/types'


// The notes root is user-selectable and resolved at startup (see notesRoot.ts).
// Paths are built absolute under it. plugin-fs takes an absolute path with no
// baseDir. `join` keeps separators correct across Windows/macOS/Linux. settings.json
// lives in <root>/.yane/ with the app's other files.
const settingsPath = () => join(getNotesRoot(), WORKSPACE_DIRNAME, 'settings.json')

// -----------------------------------------------------------------------------------------------------
// Read and write settings.json
// -----------------------------------------------------------------------------------------------------

// Reads and parses settings.json (user preferences). Returns null outside Tauri,
// or when the file doesn't exist yet (first run) / can't be parsed, so callers
// fall back to defaults.
export async function readSettings(): Promise<AppSettings | null> {
  if (!isTauri()) return null

  try {
    const raw = await readTextFile(await settingsPath())
    return JSON.parse(raw) as AppSettings
  } catch {
    // Missing (first run) or unreadable/corrupt, let the caller use defaults.
    return null
  }
}

// Writes the whole settings object back to settings.json (pretty-printed).
// Returns false outside Tauri. The single persistence point for preference edits.
export async function writeSettings(settings: AppSettings): Promise<boolean> {
  if (!isTauri()) return false

  await writeTextFile(await settingsPath(), JSON.stringify(settings, null, 2))
  return true
}
