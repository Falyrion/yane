import { activeWorkspaceStore, writeInBackground, type JsonValue } from '@/features/storage'
import { DEFAULT_SETTINGS, type AppSettings } from './model/types'

// ---------------------------------------------------------------------------
// Shared settings snapshot
// ---------------------------------------------------------------------------
// Settings are kept in the workspace store, one entry per setting (settings in the
// workspace database). Each preference has its own store (theme, image prefs, etc.),
// which loads the snapshot here and saves only its own settings through
// persistSettings(). The full object stays in memory, so modules without a store can
// read a preference at action time (currentSettings).

// The current full settings. Seeded with defaults and replaced by loadSettings()
// at startup; kept current by every persistSettings() call.
let current: AppSettings = { ...DEFAULT_SETTINGS }

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]

// Reads the saved settings over the defaults and returns them, so a store can initialise
// its ref. A setting never saved, or saved as another type than its default (by another
// version, or damaged), keeps its default. Settings that can't be read at all leave
// every default in place. Safe to call from more than one store at startup.
export async function loadSettings(): Promise<AppSettings> {
  let saved: Record<string, JsonValue> = {}
  try {
    saved = await activeWorkspaceStore().loadSettings()
  } catch (err) {
    console.error('[settings] failed to load:', err)
  }

  const next: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const key of SETTING_KEYS) {
    if (typeof saved[key] === typeof DEFAULT_SETTINGS[key]) next[key] = saved[key]
  }
  current = next as unknown as AppSettings
  return current
}

// Changes the given settings and saves them without waiting. Stores call this with just
// their own setting(s); the others are left as they are.
export function persistSettings(patch: Partial<AppSettings>): void {
  current = { ...current, ...patch }
  const values: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) values[key] = value
  }
  writeInBackground('settings', (store) => store.saveSettings(values))
}

// The current in-memory settings. Used by non-store modules (e.g. the media feature)
// that need to read a preference at action time without a Vue/Pinia context.
export function currentSettings(): AppSettings {
  return current
}
