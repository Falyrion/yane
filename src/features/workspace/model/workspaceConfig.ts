// ------------------------------------------------------------------------------
// The app's workspace list and a workspace's own file: formats and checks.
// ------------------------------------------------------------------------------
// $APPCONFIG/config.json remembers every workspace the user has opened, with a
// copy of each one's name, so the welcome page and the workspace switcher can list
// them without reading every workspace's files:
//
//   { "appVersion": "0.1.0", "activePath": "C:\\...\\My notes", "workspaces": [{ "path": "...", "name": "My notes" }], "language": "de", "checkForUpdates": true }
//
// It also holds the app's language, as it applies to the app as a whole and is
// needed before any workspace is open (the welcome page), whether the app looks for
// updates when it starts, and the version of the app that last wrote the file.
//
// A workspace's real name lives in its own <workspace>/.yane/workspace.json:
//
//   { "formatVersion": 1, "name": "My notes" }
//
// It's read when an existing workspace is opened, so the name moves with the folder.
//
// formatVersion is the version of the workspace's file format, apart from the app's
// version: it only goes up when the files a workspace holds change in a way older app
// versions can't read. With it, a newer app can tell a workspace needs converting,
// and an older one can tell a workspace is too new for it.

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
//    the updates feature). On unless the user turned it off.
export interface AppConfig {
  appVersion: string | null
  activePath: string | null
  workspaces: WorkspaceEntry[]
  language: string | null
  checkForUpdates: boolean
}

// The workspace file format this app version writes. Raise it, with a note in
// docs/app_files.md, when a change to the workspace's files breaks older versions.
export const WORKSPACE_FORMAT_VERSION = 1

// The contents of <workspace>/.yane/workspace.json.
//  - formatVersion: the workspace's file format (see WORKSPACE_FORMAT_VERSION), or
//    null when it's not known (a file from before it was saved);
//  - name: the workspace's name.
export interface WorkspaceFile {
  formatVersion: number | null
  name: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEntry(value: unknown): value is WorkspaceEntry {
  return (
    isObject(value) &&
    typeof value.path === 'string' && value.path !== '' &&
    typeof value.name === 'string' && value.name !== ''
  )
}

export function emptyAppConfig(): AppConfig {
  return { appVersion: null, activePath: null, workspaces: [], language: null, checkForUpdates: true }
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

  const appVersion = typeof data.appVersion === 'string' && data.appVersion !== '' ? data.appVersion : null
  const activePath = typeof data.activePath === 'string' && data.activePath !== '' ? data.activePath : null
  const language = typeof data.language === 'string' && data.language !== '' ? data.language : null
  // Also on for a file from before this was saved.
  const checkForUpdates = data.checkForUpdates !== false
  return { appVersion, activePath, workspaces, language, checkForUpdates }
}

// Read workspace.json's text. Null when it's not the expected shape.
export function parseWorkspaceFile(raw: string): WorkspaceFile | null {
  try {
    const data: unknown = JSON.parse(raw)
    if (isObject(data) && typeof data.name === 'string' && data.name.trim() !== '') {
      const version = data.formatVersion
      const formatVersion = typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : null
      return { formatVersion, name: data.name.trim() }
    }
  } catch {
    // Not JSON.
  }
  return null
}

// workspace.json's text for a workspace named `name`, stamped with this app's format
// version. The fields are listed one by one so the version comes first in the file.
export function workspaceFileText(name: string): string {
  const file: WorkspaceFile = { formatVersion: WORKSPACE_FORMAT_VERSION, name }
  return JSON.stringify(file, null, 2)
}

// The last part of a path, e.g. "My notes" for "C:\Users\me\Documents\My notes".
// Used as the name of a workspace that has no workspace.json yet. Handles both \
// and / separators.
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
