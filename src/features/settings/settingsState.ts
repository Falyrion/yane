import { readSettings, writeSettings } from '@/features/settings/persistence'
import { DEFAULT_SETTINGS, type AppSettings } from './model/types'

// ---------------------------------------------------------------------------
// Shared settings snapshot
// ---------------------------------------------------------------------------
// settings.json holds ONE object (AppSettings) for all preferences. Each
// preference has its own store (theme, image prefs, etc.), but they must not each
// write the file from only their own field, that would drop the others. So the
// full object lives here in memory: every store hydrates from it and persists
// through persistSettings(), which merges its patch into the snapshot and writes
// the whole thing back. One file, many stores, no clobbering.

// The current full settings. Seeded with defaults and replaced by loadSettings()
// at startup; kept current by every persistSettings() call.
let current: AppSettings = { ...DEFAULT_SETTINGS }

// Hydrate the snapshot from disk and return it, so a store can initialise its
// ref. Missing/unreadable settings (first run, or outside Tauri) leave the
// defaults in place. Safe to call from more than one store at startup. Each
// call re-reads the same file into the same merged snapshot.
export async function loadSettings(): Promise<AppSettings> {
  const saved = await readSettings()
  current = { ...DEFAULT_SETTINGS, ...(saved ?? {}) }
  return current
}

// Merge a partial into the snapshot and persist the whole object. Stores call
// this with just their own field(s); other preferences are preserved.
export async function persistSettings(patch: Partial<AppSettings>): Promise<void> {
  current = { ...current, ...patch }
  await writeSettings(current)
}

// The current in-memory settings. Used by non-store modules (e.g. the media feature)
// that need to read a preference at action time without a Vue/Pinia context.
export function currentSettings(): AppSettings {
  return current
}
