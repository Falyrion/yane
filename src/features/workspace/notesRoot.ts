import { readTextFile, writeTextFile, mkdir, exists, readDir } from '@tauri-apps/plugin-fs'
import { appConfigDir, documentDir, join } from '@tauri-apps/api/path'
import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/platform'
import { i18n } from '@/shared/i18n'
import { REPOSITORY_URL } from '@/shared/repository'
import { MemoryWorkspaceStore, TauriWorkspaceStore, setActiveWorkspaceStore, settleBackgroundWrites } from '@/features/storage'
import {
  emptyAppConfig,
  folderName,
  parseAppConfig,
  renameError,
  workspaceNameError,
  type AppConfig,
  type WorkspaceEntry,
} from '@/features/workspace/model/workspaceConfig'
import { parseBackup, problemMessage, type WorkspaceProblem } from '@/features/workspace/model/workspaceProblem'
import type { LocationRisk } from '@/features/workspace/model/workspaceLocation'

// ---------------------------------------------------------------------------
// Notes root (the active workspace folder)
// ---------------------------------------------------------------------------
// Every note/index/settings/image lives under a single "notes root" folder, the
// active workspace. There is no default folder: on the first start, or when the
// saved workspace is gone, the app shows the welcome page, where the user creates a
// new workspace or opens an existing one.
//
// The workspaces the user has opened, and which one is active, are remembered in
// config.json in the OS per-app config dir ($APPCONFIG), deliberately OUTSIDE any
// workspace, so the pointer survives a workspace folder moving. Its format is in
// model/workspaceConfig.ts.
//
// A user-chosen folder is not in the app's static capability scope, so before any
// file access we hand the path to the `set_notes_root` Rust command, which widens
// the fs + asset-protocol scope to the workspace's files for the session, but never to
// .yane: only Rust reads and writes the database (see grant_webview_access in
// workspace.rs). Nothing about the scope is persisted, only the paths in config.json are.

// A workspace root holds these folders and a text file:
//  - .yane/      the app's own files: workspace.db, the workspace's database, whose
//                presence is what marks a folder as a workspace, its lock file and its
//                daily backups;
//  - media/      the files pages show: images/, pdf/ and html/, each file named by a
//                uuid (see the media feature), made by the first file stored;
//  - themes/     the user's own themes, and templates/ their own templates (see
//                appFolder.ts). Neither exists until something is put there;
//  - README.txt  says what the folder is to someone browsing it (see writeReadme).
//
// The database is opened and closed by Rust (src-tauri/src/workspace.rs), which also
// keeps a lock on the open workspace, so no other app instance can open it at the same
// time.

// The text file at the root of a new workspace.
const README_FILE = 'README.txt'

// The resolved absolute notes root for this session. Null until a workspace is
// active. All IO joins its paths under this (see the features' persistence.ts files
// and the media feature).
let rootAbs: string | null = null

// Every workspace the user has opened, oldest first, mirrored to config.json.
let workspaces: WorkspaceEntry[] = []

// The app's language as saved in config.json: a language code, or null when none
// was picked yet. Kept here only so writing config.json doesn't drop it; the settings
// feature decides what it means.
let language: string | null = null

// Whether the app looks for updates when it starts, as saved in config.json. Kept here
// for the same reason as the language; the updates feature does the checking.
let checkForUpdates = true

// How the app writes dates and times (the calendar included), as saved in config.json: null when none was picked
// yet. Kept here for the same reason as the language, which the settings feature checks too.
export interface DateTimeFormats {
  dateFormat: string | null
  timeFormat: string | null
  calendar: string | null
}
let dateTimeFormats: DateTimeFormats = { dateFormat: null, timeFormat: null, calendar: null }

// Whether this is the app's first start: there was no config.json yet when it started.
// Stays as it is for the session, also once the file is written.
let firstStart = false

// Work to finish while the current root is still active, such as saving an open
// note, so it can't land in the next workspace.
type BeforeRootChange = () => unknown
const beforeRootChange = new Set<BeforeRootChange>()

// Runs `fn` (awaited) before each root change. If it rejects, the change is called
// off. Returns a function that removes it.
export function onBeforeRootChange(fn: BeforeRootChange): () => void {
  beforeRootChange.add(fn)
  return () => beforeRootChange.delete(fn)
}

// Absolute path to the current notes root. Throws when no workspace is active.
// Startup only shows pages once one is, and every IO helper is gated behind
// isTauri() (which is false in the browser, where no filesystem exists and this is
// never reached).
export function getNotesRoot(): string {
  if (rootAbs === null) {
    throw new Error('No workspace is active')
  }
  return rootAbs
}

// The current notes root, or null when no workspace is active. Used by the UI
// (rootPathStore) to show the location without risking the throw above.
export function currentNotesRoot(): string | null {
  return rootAbs
}

// Every remembered workspace (a fresh copy each call, so Vue refs that mirror it
// re-trigger on change). Empty outside Tauri.
export function currentWorkspaces(): WorkspaceEntry[] {
  return workspaces.map((w) => ({ ...w }))
}

// ---------------------------------------------------------------------------
// config.json
// ---------------------------------------------------------------------------

async function configFilePath(): Promise<string> {
  return join(await appConfigDir(), 'config.json')
}

// config.json's text, or null when there is none (first start) or it can't be read.
async function readConfigText(): Promise<string | null> {
  try {
    return await readTextFile(await configFilePath())
  } catch {
    return null
  }
}

// Missing (first start) or unreadable config both mean: no workspaces yet.
async function readConfig(): Promise<AppConfig> {
  const text = await readConfigText()
  return text === null ? emptyAppConfig() : parseAppConfig(text)
}

// Write `config` to config.json, creating $APPCONFIG on first write. The file is
// always stamped with this app's version, whatever `config` holds (a config read
// from disk carries the version that wrote it before). The fields are listed one by
// one so the version comes first in the file and nothing else slips in.
async function writeConfigFile(config: Omit<AppConfig, 'appVersion'>): Promise<void> {
  const file: AppConfig = {
    appVersion: await getVersion(),
    activePath: config.activePath,
    workspaces: config.workspaces,
    language: config.language,
    checkForUpdates: config.checkForUpdates,
    dateFormat: config.dateFormat,
    timeFormat: config.timeFormat,
    calendar: config.calendar,
  }
  const dir = await appConfigDir()
  await mkdir(dir, { recursive: true })
  await writeTextFile(await join(dir, 'config.json'), JSON.stringify(file, null, 2))
}

// Persist the active workspace, the list and the settings that apply to the whole app.
async function writeConfig(): Promise<void> {
  await writeConfigFile({ activePath: rootAbs, workspaces, language, checkForUpdates, ...dateTimeFormats })
}

// Add `entry` to the list, or update the name of the entry with its path.
function rememberWorkspace(entry: WorkspaceEntry): void {
  const index = workspaces.findIndex((w) => w.path === entry.path)
  if (index === -1) workspaces = [...workspaces, entry]
  else workspaces = workspaces.map((w, i) => (i === index ? entry : w))
}

// ---------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------

// The language saved in config.json (read by initNotesRoot), or null when none was
// picked yet. Always null outside Tauri.
export function currentLanguage(): string | null {
  return language
}

// Save the language the user picked. It's merged into
// config.json as the file is, rather than written from this session's state: on
// the welcome page the saved activePath may be a missing workspace, and changing
// the language mustn't forget it. Does nothing on disk outside Tauri.
export async function saveLanguage(code: string): Promise<void> {
  language = code
  if (!isTauri()) return
  const config = await readConfig()
  await writeConfigFile({ ...config, language })
}

// ---------------------------------------------------------------------------
// Date and time formats
// ---------------------------------------------------------------------------

// The formats saved in config.json (read by initNotesRoot). Always none outside Tauri.
export function currentDateTimeFormats(): DateTimeFormats {
  return { ...dateTimeFormats }
}

// Save the formats the user picked. Merged into config.json as the file is, like the
// language.
export async function saveDateTimeFormats(formats: DateTimeFormats): Promise<void> {
  dateTimeFormats = { ...formats }
  if (!isTauri()) return
  const config = await readConfig()
  await writeConfigFile({ ...config, ...dateTimeFormats })
}

// ---------------------------------------------------------------------------
// Update checks
// ---------------------------------------------------------------------------

// Whether the app looks for updates when it starts, as saved in config.json (read by
// initNotesRoot).
export function currentCheckForUpdates(): boolean {
  return checkForUpdates
}

// Whether the app was started for the first time (see firstStart above).
export function isFirstStart(): boolean {
  return firstStart
}

// Save whether the app looks for updates when it starts. Merged into config.json as
// the file is, like the language.
export async function saveCheckForUpdates(value: boolean): Promise<void> {
  checkForUpdates = value
  if (!isTauri()) return
  const config = await readConfig()
  await writeConfigFile({ ...config, checkForUpdates })
}

// ---------------------------------------------------------------------------
// Workspace folders
// ---------------------------------------------------------------------------

// Grant fs + asset-protocol access to the workspace in `root` for this session: the
// folder, the files right in it and the folders that hold files (media/, themes/ and
// templates/), but not .yane. Works before the folder exists, so a new workspace can be
// created there.
async function grantAccess(root: string): Promise<void> {
  await invoke('set_notes_root', { path: root })
}

// ---------------------------------------------------------------------------
// The workspace database
// ---------------------------------------------------------------------------

type DatabaseOpen =
  | { kind: 'opened'; name: string }
  | { kind: 'not-a-workspace' }
  | { kind: 'unavailable'; problem: WorkspaceProblem }

// A command's error: { code, ...details } from Rust (see WorkspaceError in
// workspace.rs), or anything else if the call itself failed.
function errorCode(err: unknown): string | null {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : null
}

function errorMessage(err: unknown): string {
  const message = (err as { message?: unknown } | null)?.message
  if (typeof message === 'string') return message
  if (errorCode(err) === 'locked') return problemMessage({ code: 'locked' })
  return errorCode(err) ?? String(err)
}

// Open the database of the workspace in `root`, which then becomes the open one in
// Rust. When it fails, the workspace open before stays open.
async function openDatabase(root: string): Promise<DatabaseOpen> {
  try {
    const { name } = await invoke<{ name: string }>('open_workspace', { root })
    return { kind: 'opened', name }
  } catch (err) {
    const code = errorCode(err)
    if (code === 'not-a-workspace') return { kind: 'not-a-workspace' }
    if (code === 'locked' || code === 'too-new') return { kind: 'unavailable', problem: { code } }
    if (code === 'damaged') {
      const backup = parseBackup((err as { backup?: unknown }).backup)
      return { kind: 'unavailable', problem: { code, backup } }
    }
    return { kind: 'unavailable', problem: { code: 'failed', message: errorMessage(err) } }
  }
}

// README.txt's text: what the folder is, what's safe to do with it and what breaks
// it. Media files are named by UUID, so without it someone browsing the folder can't
// tell which is which and may rename them, which breaks the pages that show them. Written in
// the language of the moment, like other texts the app saves.
function readmeText(): string {
  const t = i18n.global.t
  return [
    t('workspace.readme.intro'),
    '',
    t('workspace.readme.contentsTitle'),
    `  .yane/       ${t('workspace.readme.contentsAppFolder')}`,
    `  media/       ${t('workspace.readme.contentsMediaFolder')}`,
    `  themes/      ${t('workspace.readme.contentsThemesFolder')}`,
    `  templates/   ${t('workspace.readme.contentsTemplatesFolder')}`,
    '',
    t('workspace.readme.safeTitle'),
    `  - ${t('workspace.readme.safeCopy')}`,
    `  - ${t('workspace.readme.safeMove', { option: t('workspace.open.submit') })}`,
    `  - ${t('workspace.readme.safeThemes')}`,
    `  - ${t('workspace.readme.safeTemplates', { option: t('editorNote.menu.template') })}`,
    '',
    t('workspace.readme.riskTitle'),
    `  - ${t('workspace.readme.riskSync')}`,
    `  - ${t('workspace.readme.riskMediaFiles')}`,
    `  - ${t('workspace.readme.riskEditing')}`,
    '',
    t('workspace.readme.export'),
    '',
    t('workspace.readme.more', { url: REPOSITORY_URL }),
    '',
  ].join('\n')
}

// Write README.txt into a new workspace. Only on creation: an opened workspace
// doesn't get one, and it's never rewritten, so a user who edits or deletes it keeps
// it that way. It's a courtesy, so failing to write it doesn't stop the workspace
// from being created.
async function writeReadme(root: string): Promise<void> {
  try {
    await writeTextFile(await join(root, README_FILE), readmeText())
  } catch {
    // Nothing to do: the workspace works without it.
  }
}

// Whether `root` holds a workspace: its database is present. Asked of Rust, as the
// WebView can't look into .yane. Never throws, a missing folder or any error counts as
// no workspace.
async function isWorkspace(root: string): Promise<boolean> {
  try {
    await grantAccess(root)
    return await invoke<boolean>('is_workspace', { root })
  } catch {
    return false
  }
}

type ActivateResult =
  | { kind: 'activated'; workspace: WorkspaceEntry }
  | { kind: 'not-a-workspace' }
  | { kind: 'unavailable'; problem: WorkspaceProblem }

// The store of the open workspace on the desktop. It keeps no state of its own (Rust holds
// the open database), so one serves every workspace.
const databaseStore = new TauriWorkspaceStore()

// Make the workspace in `root` the active one: finish the current one's work, grant
// access, open its database, then remember it as active in
// config.json, under the name its database holds. When it can't be opened, the current
// workspace stays active.
async function activate(root: string): Promise<ActivateResult> {
  if (rootAbs !== null && rootAbs !== root) {
    await Promise.all([...beforeRootChange].map((fn) => fn()))
    // Favourites, tabs and settings saved along the way, too.
    await settleBackgroundWrites()
  }
  await grantAccess(root)
  const opened = await openDatabase(root)
  if (opened.kind !== 'opened') return opened

  rootAbs = root
  setActiveWorkspaceStore(databaseStore)
  const workspace = { path: root, name: opened.name }
  rememberWorkspace(workspace)
  await writeConfig()
  return { kind: 'activated', workspace }
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

// What startup found:
//  - 'ready':       the saved workspace is active;
//  - 'none':        no workspace was active (first start, or config.json unreadable);
//  - 'missing':     the saved workspace's folder is gone or no longer a workspace;
//  - 'unavailable': the saved workspace is there but couldn't be opened.
export type StartupResult =
  | { kind: 'ready' }
  | { kind: 'none' }
  | { kind: 'missing'; workspace: WorkspaceEntry }
  | { kind: 'unavailable'; workspace: WorkspaceEntry; problem: WorkspaceProblem }

// Read config.json and activate the saved workspace, if it's still there. A missing
// workspace is never recreated: the welcome page tells the user instead. Outside
// Tauri (browser dev, no filesystem) this reports 'ready' with an empty workspace in
// memory, which is gone on reload.
export async function initNotesRoot(): Promise<StartupResult> {
  if (!isTauri()) {
    setActiveWorkspaceStore(new MemoryWorkspaceStore())
    return { kind: 'ready' }
  }

  rootAbs = null
  setActiveWorkspaceStore(null)
  const text = await readConfigText()
  firstStart = text === null
  const config = text === null ? emptyAppConfig() : parseAppConfig(text)
  workspaces = config.workspaces
  language = config.language
  checkForUpdates = config.checkForUpdates
  dateTimeFormats = { dateFormat: config.dateFormat, timeFormat: config.timeFormat, calendar: config.calendar }

  const active = config.activePath
  if (active === null) return { kind: 'none' }

  const entry = workspaces.find((w) => w.path === active) ?? { path: active, name: folderName(active) }
  if (!(await isWorkspace(active))) return { kind: 'missing', workspace: entry }

  // Nothing is active yet, so this is the same as activating it, but without writing
  // config.json when nothing in it changed.
  const opened = await openDatabase(active)
  if (opened.kind === 'not-a-workspace') return { kind: 'missing', workspace: entry }
  if (opened.kind === 'unavailable') return { kind: 'unavailable', workspace: entry, problem: opened.problem }

  rootAbs = active
  setActiveWorkspaceStore(databaseStore)
  const listed = workspaces.find((w) => w.path === active)
  if (listed?.name !== opened.name) {
    rememberWorkspace({ path: active, name: opened.name })
    await writeConfig()
  }
  return { kind: 'ready' }
}

// ---------------------------------------------------------------------------
// Creating, opening and switching workspaces
// ---------------------------------------------------------------------------

// Whether `path` is a risky place for a workspace: synced by a cloud service, or on a
// network drive. Null when it looks fine, outside Tauri, or when it couldn't be told:
// the warning is only advice, so it never gets in the way.
export async function workspaceLocationRisk(path: string): Promise<LocationRisk | null> {
  if (!isTauri() || path === '') return null
  try {
    return await invoke<LocationRisk | null>('check_workspace_location', { path })
  } catch (err) {
    console.error('[workspace] failed to check the workspace location:', err)
    return null
  }
}

// The folder the welcome page suggests for a new workspace: the user's Documents.
// Empty outside Tauri.
export async function defaultWorkspaceParent(): Promise<string> {
  if (!isTauri()) return ''
  return documentDir()
}

export type CreateResult =
  | { kind: 'created'; workspace: WorkspaceEntry }
  | { kind: 'error'; message: string }

// Create a workspace in a new folder named `name` inside `parent`, and make it
// active. An existing empty folder of that name is used as it is; a folder with
// other content, or a workspace already there, is refused.
export async function createWorkspace(parent: string, rawName: string): Promise<CreateResult> {
  const name = rawName.trim()
  const nameError = workspaceNameError(name)
  if (nameError) return { kind: 'error', message: nameError }
  if (parent === '') return { kind: 'error', message: i18n.global.t('workspace.create.locationMissing') }

  const root = await join(parent, name)
  await grantAccess(root)

  const alreadyWorkspace = () => ({
    kind: 'error' as const,
    message: i18n.global.t('workspace.create.alreadyWorkspace', { path: root, option: i18n.global.t('workspace.open.submit') }),
  })

  if (await exists(root)) {
    if (await isWorkspace(root)) return alreadyWorkspace()
    if ((await readDir(root)).length > 0) {
      return {
        kind: 'error',
        message: i18n.global.t('workspace.create.folderNotEmpty', { name }),
      }
    }
  }

  await mkdir(root, { recursive: true })
  try {
    await invoke('create_workspace', { root, name })
  } catch (err) {
    if (errorCode(err) === 'already-exists') return alreadyWorkspace()
    return { kind: 'error', message: i18n.global.t('workspace.create.failed', { error: errorMessage(err) }) }
  }
  await writeReadme(root)

  const result = await activate(root)
  if (result.kind === 'activated') return { kind: 'created', workspace: result.workspace }
  const error = result.kind === 'unavailable' ? problemMessage(result.problem) : result.kind
  return { kind: 'error', message: i18n.global.t('workspace.create.failed', { error }) }
}

export type OpenResult =
  | { kind: 'opened'; workspace: WorkspaceEntry }
  | { kind: 'not-a-workspace' }
  | { kind: 'unavailable'; problem: WorkspaceProblem }

// Open the workspace in `root` and make it active, under the name its database holds.
export async function openWorkspace(root: string): Promise<OpenResult> {
  if (!(await isWorkspace(root))) return { kind: 'not-a-workspace' }

  const result = await activate(root)
  return result.kind === 'activated' ? { kind: 'opened', workspace: result.workspace } : result
}

export type SwitchResult =
  | { kind: 'switched' }
  | { kind: 'missing' }
  | { kind: 'unavailable'; problem: WorkspaceProblem }

// Switch to a remembered workspace. 'missing' when its folder isn't a workspace
// anymore (moved or deleted). The active workspace stays as it was unless it switched.
export async function switchWorkspace(root: string): Promise<SwitchResult> {
  if (!(await isWorkspace(root))) return { kind: 'missing' }

  const result = await activate(root)
  if (result.kind === 'activated') return { kind: 'switched' }
  if (result.kind === 'not-a-workspace') return { kind: 'missing' }
  return result
}

// Put the backup `name` (one of the daily copies in .yane/backups) in place of the damaged
// database of the workspace in `root`, which isn't open. The damaged files stay in .yane
// under another name. Returns what went wrong, or null; the workspace is opened as usual
// afterwards.
export async function restoreWorkspaceBackup(root: string, name: string): Promise<string | null> {
  try {
    await grantAccess(root)
    await invoke('restore_backup', { root, backup: name })
    return null
  } catch (err) {
    console.error('[workspace] failed to restore the backup:', err)
    return errorMessage(err)
  }
}

// Back up the active workspace into a new folder in `parent`: a copy of its database,
// and with `withFiles` of its media files, themes, templates and README too. The copy
// opens as a workspace of its own. Returns the new folder, or throws what went wrong as
// a message.
export async function backupWorkspace(parent: string, withFiles: boolean): Promise<string> {
  try {
    return await invoke<string>('backup_workspace', { parent, withFiles })
  } catch (err) {
    console.error('[workspace] failed to back up the workspace:', err)
    throw new Error(errorMessage(err))
  }
}

// Rename the active workspace: its database (the name's source) and the copy in
// config.json. The folder keeps its name. Returns what's wrong with the name, or null
// once it's saved.
export async function renameWorkspace(rawName: string): Promise<string | null> {
  if (rootAbs === null) return i18n.global.t('workspace.noneOpen')
  const name = rawName.trim()
  const error = renameError(name)
  if (error) return error

  await invoke('rename_workspace', { name })
  rememberWorkspace({ path: rootAbs, name })
  await writeConfig()
  return null
}

// Drop `root` from the list and persist the change. Its folder stays on disk. The
// active workspace can't be dropped.
export async function forgetWorkspace(root: string): Promise<void> {
  if (root === rootAbs) return
  const next = workspaces.filter((w) => w.path !== root)
  if (next.length === workspaces.length) return

  workspaces = next
  await writeConfig()
}
