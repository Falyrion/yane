// ------------------------------------------------------------------------------
// The app's workspace list: its format, and the checks on workspace names.
// ------------------------------------------------------------------------------
// $APPCONFIG/config.json remembers every workspace the user has opened, with a
// copy of each one's name, so the welcome page and the workspace switcher can list
// them without reading every workspace's files:
//
//   { "appVersion": "0.1.0", "activePath": "C:\\...\\My notes", "workspaces": [{ "path": "...", "name": "My notes" }], "language": "de", "checkForUpdates": true, "dateFormat": "dmy", "timeFormat": "24h", "calendar": "human-era" }
//
// It also holds the app's language, as it applies to the app as a whole and is
// needed before any workspace is open (the welcome page), whether the app looks for
// updates when it starts, how it writes dates and times, the calendar it counts
// years in, and the version of the app that last wrote the file.
//
// A workspace's real name lives in its own database (<workspace>/.yane/workspace.db).
// It's read when the workspace is opened, so the name moves with the folder.

import { i18n } from '@/shared/i18n'

// One remembered workspace: its folder and a copy of its name.
export interface WorkspaceEntry {
  path: string
  name: string
}

// The contents of $APPCONFIG/config.json.
//  - appVersion: the version of the app that last wrote the file (the version in
//    tauri.conf.json), or null when it's not known (a file from before it was saved);
//  - activePath: the workspace to open on startup, or null for the welcome page;
//  - workspaces: every workspace the user has opened or created;
//  - language: the language code the user picked, or null when none was picked yet
//    (the app then uses the system's).
//    Not checked against the languages there are; the settings feature does that;
//  - checkForUpdates: whether the app looks for a newer release when it starts (see
//    the updates feature). On unless the user turned it off;
//  - dateFormat, timeFormat: how dates and times are written, or null when none was picked
//    yet. Not checked against the formats there are, like the language;
//  - calendar: the calendar years are shown in, or null when none was picked yet. Not
//    checked either.
export interface AppConfig {
  appVersion: string | null
  activePath: string | null
  workspaces: WorkspaceEntry[]
  language: string | null
  checkForUpdates: boolean
  dateFormat: string | null
  timeFormat: string | null
  calendar: string | null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// A text that isn't empty, or null for anything else.
function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function isEntry(value: unknown): value is WorkspaceEntry {
  return (
    isObject(value) &&
    typeof value.path === 'string' && value.path !== '' &&
    typeof value.name === 'string' && value.name !== ''
  )
}

export function emptyAppConfig(): AppConfig {
  return {
    appVersion: null,
    activePath: null,
    workspaces: [],
    language: null,
    checkForUpdates: true,
    dateFormat: null,
    timeFormat: null,
    calendar: null,
  }
}

// Read config.json's text. Anything that isn't the expected shape counts as no
// config (the welcome page), and bad workspace entries are dropped one by one, as
// are later entries for a path that's already listed.
export function parseAppConfig(raw: string): AppConfig {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return emptyAppConfig()
  }
  if (!isObject(data)) return emptyAppConfig()

  const workspaces: WorkspaceEntry[] = []
  if (Array.isArray(data.workspaces)) {
    for (const item of data.workspaces) {
      if (isEntry(item) && !workspaces.some((w) => w.path === item.path)) {
        workspaces.push({ path: item.path, name: item.name })
      }
    }
  }

  return {
    appVersion: textOrNull(data.appVersion),
    activePath: textOrNull(data.activePath),
    workspaces,
    language: textOrNull(data.language),
    // Also on for a file from before this was saved.
    checkForUpdates: data.checkForUpdates !== false,
    dateFormat: textOrNull(data.dateFormat),
    timeFormat: textOrNull(data.timeFormat),
    calendar: textOrNull(data.calendar),
  }
}

// The last part of a path, e.g. "My notes" for "C:\Users\me\Documents\My notes".
// Used as the name of a workspace before its own name is known. Handles both \ and /
// separators.
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

// The separator to join onto `path`: \ for a Windows path, / otherwise.
export function pathSeparator(path: string): string {
  return path.includes('\\') ? '\\' : '/'
}

// Windows refuses these as file or folder names, with or without an extension.
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

// Characters no folder name may contain on Windows (and / on every system).
const INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001f]/

// Renaming a workspace only changes its name, never its folder, so any characters
// are fine. Returns what's wrong with `name` (already trimmed), or null.
export function renameError(name: string): string | null {
  const { t } = i18n.global
  if (name === '') return t('workspace.nameErrors.empty')
  if (name.length > 100) return t('workspace.nameErrors.tooLong')
  return null
}

// A new workspace's name is also its folder's name, so it must be a valid folder
// name everywhere the workspace might be synced to. Returns what's wrong with
// `name` (already trimmed), or null when it's fine.
export function workspaceNameError(name: string): string | null {
  const { t } = i18n.global
  if (name === '') return t('workspace.nameErrors.empty')
  if (name.length > 100) return t('workspace.nameErrors.tooLong')
  // The characters go in as a value: "|" is part of the translations' own syntax.
  if (INVALID_CHARS.test(name)) return t('workspace.nameErrors.invalidChars', { chars: '< > : " / \\ | ? *' })
  if (name.endsWith('.')) return t('workspace.nameErrors.endsWithDot')
  if (RESERVED_NAMES.test(name)) return t('workspace.nameErrors.reserved', { name })
  return null
}
