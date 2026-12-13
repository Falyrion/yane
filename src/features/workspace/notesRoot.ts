import { readTextFile, writeTextFile, mkdir, exists, readDir } from '@tauri-apps/plugin-fs'
import { appConfigDir, documentDir, join } from '@tauri-apps/api/path'
import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '@/shared/platform'
import { i18n } from '@/shared/i18n'
import { REPOSITORY_URL } from '@/shared/repository'
import {
  emptyAppConfig,
  folderName,
  parseAppConfig,
  parseWorkspaceFile,
  renameError,
  workspaceFileText,
  workspaceNameError,
  type AppConfig,
  type WorkspaceEntry,
} from '@/features/workspace/model/workspaceConfig'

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
// the fs + asset-protocol scope to it for the session (nothing about the scope is
// persisted, only the paths in config.json are).

// A workspace root holds two folders and a text file:
//  - .yane/      the app's own files (index.json + .bak, graph.json, recents.json,
//                favourites.json, settings.json, workspace.json). Its presence is what marks a folder
//                as a workspace;
//  - notes/      one folder per page;
//  - README.txt  says what the folder is to someone browsing it (see writeReadme).
export const WORKSPACE_DIRNAME = '.yane'

// The workspace's own file in .yane/, holding its name.
const WORKSPACE_FILE = 'workspace.json'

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

// Whether this is the app's first start: there was no config.json yet when it started.
// Stays as it is for the session, also once the file is written.
let firstStart = false

// Extra files a new workspace starts with, as { fileName: contents }. Other features
// own these formats, so the app provides them through setSeedFiles() at startup.
let seedFiles: Record<string, string> = {}

export function setSeedFiles(files: Record<string, string>): void {
  seedFiles = files
}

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
  }
  const dir = await appConfigDir()
  await mkdir(dir, { recursive: true })
  await writeTextFile(await join(dir, 'config.json'), JSON.stringify(file, null, 2))
}

// Persist the active workspace, the list, the language and the update setting.
async function writeConfig(): Promise<void> {
  await writeConfigFile({ activePath: rootAbs, workspaces, language, checkForUpdates })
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

// Grant fs + asset-protocol access to `root` (and everything under it) for this
// session. Works before the folder exists, so a new workspace can be created there.
async function grantAccess(root: string): Promise<void> {
  await invoke('set_notes_root', { path: root })
}

// Initialise the workspace layout under `root`, creating only what's missing:
//   - the folder   .yane/    (the app's own files, see WORKSPACE_DIRNAME)
//   - the folder   notes/    (each page lives in its own notes/<uuid>/ dir)
//   - .yane/index.json   seeded with {"pages": []}  (the empty page tree)
//   - the seed files from setSeedFiles() in .yane/ (settings.json with the
//     app defaults)
// It's create-if-missing on purpose: an existing workspace is adopted as-is (never
// overwriting index.json/settings.json and losing the user's notes/preferences).
// Requires access to `root` (grantAccess) first.
async function initWorkspace(root: string): Promise<void> {
  const appDir = await join(root, WORKSPACE_DIRNAME)
  await mkdir(appDir, { recursive: true })
  await mkdir(await join(root, 'notes'), { recursive: true })

  const indexFile = await join(appDir, 'index.json')
  if (!(await exists(indexFile))) {
    await writeTextFile(indexFile, JSON.stringify({ pages: [] }, null, 2))
  }

  for (const [name, contents] of Object.entries(seedFiles)) {
    const file = await join(appDir, name)
    if (!(await exists(file))) {
      await writeTextFile(file, contents)
    }
  }
}

// The name in `root`'s workspace.json, or null when the file is missing or broken.
async function readWorkspaceName(root: string): Promise<string | null> {
  try {
    const raw = await readTextFile(await join(root, WORKSPACE_DIRNAME, WORKSPACE_FILE))
    return parseWorkspaceFile(raw)?.name ?? null
  } catch {
    return null
  }
}

// Write workspace.json with `name` and this app's format version. Every write
// stamps the version, so a workspace from before formatVersion existed gets it the
// next time its file is written (opened without one, or renamed).
async function writeWorkspaceFile(root: string, name: string): Promise<void> {
  const appDir = await join(root, WORKSPACE_DIRNAME)
  await mkdir(appDir, { recursive: true })
  await writeTextFile(await join(appDir, WORKSPACE_FILE), workspaceFileText(name))
}

// README.txt's text: what the folder is, what's safe to do with it and what breaks
// it. Pages sit in folders named by UUID, so without it someone browsing the folder
// can't tell which is which and may rename them, which loses the pages. Written in
// the language of the moment, like other texts the app saves.
function readmeText(): string {
  const t = i18n.global.t
  return [
    t('workspace.readme.intro'),
    '',
    t('workspace.readme.contentsTitle'),
    `  .yane/   ${t('workspace.readme.contentsAppFolder')}`,
    `  notes/   ${t('workspace.readme.contentsNotesFolder')}`,
    '',
    t('workspace.readme.safeTitle'),
    `  - ${t('workspace.readme.safeSync')}`,
    `  - ${t('workspace.readme.safeMove', { option: t('workspace.open.submit') })}`,
    `  - ${t('workspace.readme.safeThemes')}`,
    `  - ${t('workspace.readme.safeTemplates')}`,
    '',
    t('workspace.readme.riskTitle'),
    `  - ${t('workspace.readme.riskNoteFolders')}`,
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

// Whether `root` holds a workspace: its .yane folder is present. Never throws,
// a missing folder or any read error counts as no workspace.
async function isWorkspace(root: string): Promise<boolean> {
  try {
    await grantAccess(root)
    return await exists(await join(root, WORKSPACE_DIRNAME))
  } catch {
    return false
  }
}

// Make `entry` the active workspace: finish the current one's work, grant access,
// fill in any missing files, then remember it as active in config.json.
async function activate(entry: WorkspaceEntry): Promise<void> {
  if (rootAbs !== null && rootAbs !== entry.path) {
    await Promise.all([...beforeRootChange].map((fn) => fn()))
  }
  await grantAccess(entry.path)
  await initWorkspace(entry.path)
  rootAbs = entry.path
  rememberWorkspace(entry)
  await writeConfig()
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

// What startup found:
//  - 'ready':   the saved workspace is active;
//  - 'none':    no workspace was active (first start, or config.json unreadable);
//  - 'missing': the saved workspace's folder is gone or no longer a workspace.
export type StartupResult =
  | { kind: 'ready' }
  | { kind: 'none' }
  | { kind: 'missing'; workspace: WorkspaceEntry }

// Read config.json and activate the saved workspace, if it's still there. A missing
// workspace is never recreated: the welcome page tells the user instead. Outside
// Tauri (browser dev, no filesystem) this reports 'ready' and does nothing, so the
// app runs in memory as before.
export async function initNotesRoot(): Promise<StartupResult> {
  if (!isTauri()) return { kind: 'ready' }

  const text = await readConfigText()
  firstStart = text === null
  const config = text === null ? emptyAppConfig() : parseAppConfig(text)
  workspaces = config.workspaces
  language = config.language
  checkForUpdates = config.checkForUpdates

  const active = config.activePath
  if (active === null) return { kind: 'none' }

  const entry = workspaces.find((w) => w.path === active) ?? { path: active, name: folderName(active) }
  if (!(await isWorkspace(active))) return { kind: 'missing', workspace: entry }

  const listed = workspaces.some((w) => w.path === active)
  await initWorkspace(active)
  rootAbs = active
  if (!listed) {
    rememberWorkspace(entry)
    await writeConfig()
  }
  return { kind: 'ready' }
}

// ---------------------------------------------------------------------------
// Creating, opening and switching workspaces
// ---------------------------------------------------------------------------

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

  if (await exists(root)) {
    if (await exists(await join(root, WORKSPACE_DIRNAME))) {
      return {
        kind: 'error',
        message: i18n.global.t('workspace.create.alreadyWorkspace', { path: root, option: i18n.global.t('workspace.open.submit') }),
      }
    }
    if ((await readDir(root)).length > 0) {
      return {
        kind: 'error',
        message: i18n.global.t('workspace.create.folderNotEmpty', { name }),
      }
    }
  }

  await mkdir(root, { recursive: true })
  await writeWorkspaceFile(root, name)
  await writeReadme(root)
  const workspace = { path: root, name }
  await activate(workspace)
  return { kind: 'created', workspace }
}

export type OpenResult =
  | { kind: 'opened'; workspace: WorkspaceEntry }
  | { kind: 'not-a-workspace' }

// Open the workspace in `root` and make it active. Its name comes from its
// workspace.json; a workspace without one is named after its folder, and gets the
// file written.
export async function openWorkspace(root: string): Promise<OpenResult> {
  if (!(await isWorkspace(root))) return { kind: 'not-a-workspace' }

  let name = await readWorkspaceName(root)
  if (name === null) {
    name = folderName(root)
    await writeWorkspaceFile(root, name)
  }

  const workspace = { path: root, name }
  await activate(workspace)
  return { kind: 'opened', workspace }
}

// Switch to a remembered workspace. Its name is the saved copy; the folder is only
// checked for being a workspace. Returns false when it isn't one anymore (moved or
// deleted), leaving the active workspace as it was.
export async function switchWorkspace(root: string): Promise<boolean> {
  if (!(await isWorkspace(root))) return false
  const workspace = workspaces.find((w) => w.path === root) ?? { path: root, name: folderName(root) }
  await activate(workspace)
  return true
}

// Rename the active workspace: its workspace.json (the name's source) and the copy
// in config.json. The folder keeps its name. Returns what's wrong with the name, or
// null once it's saved.
export async function renameWorkspace(rawName: string): Promise<string | null> {
  if (rootAbs === null) return i18n.global.t('workspace.noneOpen')
  const name = rawName.trim()
  const error = renameError(name)
  if (error) return error

  await writeWorkspaceFile(rootAbs, name)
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
