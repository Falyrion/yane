import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { open } from '@tauri-apps/plugin-dialog'
import {
  initNotesRoot,
  createWorkspace,
  openWorkspace,
  switchWorkspace,
  renameWorkspace,
  forgetWorkspace,
  restoreWorkspaceBackup,
  backupWorkspace,
  defaultWorkspaceParent,
  workspaceLocationRisk,
  currentNotesRoot,
  currentWorkspaces,
  currentCheckForUpdates,
  isFirstStart,
  saveCheckForUpdates,
} from '@/features/workspace/notesRoot'
import { folderName, type WorkspaceEntry } from '@/features/workspace/model/workspaceConfig'
import type { WorkspaceProblem } from '@/features/workspace/model/workspaceProblem'
import type { LocationRisk } from '@/features/workspace/model/workspaceLocation'
import { isTauri } from '@/shared/platform'
import { i18n } from '@/shared/i18n'

// The workspace name shown in the browser build (a demo, see activeName). A name, so
// not translated.
const DEMO_WORKSPACE_NAME = 'Demo Workspace'

// What the app provides so this store needn't know about other features.
export interface WorkspaceConfig {
  // Runs after the active workspace changes, before create()/openExisting()/
  // switchTo() return, so data loaded from the previous workspace (or none, on the
  // welcome page) can be loaded first.
  onRootChanged: () => Promise<void>
  // Runs once a new workspace is created and loaded (after onRootChanged), to add
  // what it starts with, such as a first page. Returns the route to open, or null
  // for the home page.
  onCreated: () => Promise<string | null>
  // The route to show once an existing workspace is opened or switched to (after
  // onRootChanged), such as its most recent page. Null for the home page.
  startRoute: () => string | null
}

// How "Create workspace" ended: what went wrong, or the route to open.
export type CreateOutcome =
  | { kind: 'created'; route: string }
  | { kind: 'error'; message: string }

// How "Open existing workspace folder" ended. 'damaged': its database is damaged, which
// the welcome page's notice about it shows, with the backup that can be restored.
export type OpenOutcome =
  | { kind: 'opened' }
  | { kind: 'cancelled' }
  | { kind: 'not-a-workspace'; folder: string }
  | { kind: 'damaged' }
  | { kind: 'unavailable'; folder: string; problem: WorkspaceProblem }

// How "Restore backup" on the notice for a damaged workspace ended. 'not-opened': the
// backup took the database's place, but the workspace still couldn't be opened, which the
// notice then shows.
export type RestoreOutcome =
  | { kind: 'opened' }
  | { kind: 'not-opened' }
  | { kind: 'error'; message: string }

// How "Back up workspace" in Settings ended: the backup's folder, or what went wrong.
export type BackupOutcome =
  | { kind: 'saved'; folder: string }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }

// A remembered workspace that is there but couldn't be opened, and why.
export interface UnavailableWorkspace {
  workspace: WorkspaceEntry
  problem: WorkspaceProblem
}

// Reactive mirror of the workspaces. The source of truth is the notesRoot module;
// this store exposes it to the UI and runs the folder pickers. load() once at
// startup, user actions update + persist.
export const useRootPathStore = defineStore('rootPath', () => {
  // Absolute path of the active workspace, or null when none is active (welcome
  // page) or outside Tauri.
  const path = ref<string | null>(null)

  // Every workspace the user has opened or created, with a copy of its name.
  const workspaces = ref<WorkspaceEntry[]>([])

  // A remembered workspace that turned out to be gone, at startup or when switching
  // to it. The welcome page shows a notice for it until it's found, removed or
  // another workspace is opened.
  const missing = ref<WorkspaceEntry | null>(null)

  // A remembered workspace that couldn't be opened at startup or when switching to it,
  // though its folder is there (another app instance has it open, say), or a picked one
  // whose database is damaged. The welcome page shows a notice for it, like for a missing
  // one.
  const unavailable = ref<UnavailableWorkspace | null>(null)

  // Whether the active workspace's folder is a risky place for it (synced by a cloud
  // service, or on a network drive), for the warning in Settings. Null when it looks
  // fine or no workspace is active.
  const locationRisk = ref<LocationRisk | null>(null)

  // Whether to show the toast about that risk: after the user opened or switched to such
  // a workspace, until they close it. Not at startup, where it would come up every time,
  // and not for a new workspace, which was warned about before it was created.
  const locationNotice = ref(false)

  // Whether the app looks for updates when it starts. Here because it's saved in
  // config.json with the workspaces; the updates feature does the checking.
  const checkForUpdates = ref(true)

  // Whether the app was started for the first time: nothing was saved by it yet. Set by
  // load() and the same for the whole session.
  const firstStart = ref(false)

  // The active workspace's name, or null when none is active. The browser build is a
  // demo without workspaces, so it always shows the demo's name.
  const activeName = computed(() => {
    if (!isTauri()) return DEMO_WORKSPACE_NAME
    if (path.value === null) return null
    return workspaces.value.find((w) => w.path === path.value)?.name ?? folderName(path.value)
  })

  let onRootChanged: WorkspaceConfig['onRootChanged'] = async () => {}
  let onCreated: WorkspaceConfig['onCreated'] = async () => null
  let configuredStartRoute: WorkspaceConfig['startRoute'] = () => null

  // Must run before load() (App.vue calls this during setup).
  function configure(config: WorkspaceConfig) {
    onRootChanged = config.onRootChanged
    onCreated = config.onCreated
    configuredStartRoute = config.startRoute
  }

  // Where to go once a workspace is opened or switched to: what the app names
  // (its most recent page), else the home page.
  function startRoute(): string {
    try {
      return configuredStartRoute() ?? '/'
    } catch (err) {
      console.error('[workspace] failed to find the start page:', err)
      return '/'
    }
  }

  function sync() {
    path.value = currentNotesRoot()
    workspaces.value = currentWorkspaces()
    checkForUpdates.value = currentCheckForUpdates()
  }

  // Resolve and activate the saved workspace. Must run at startup BEFORE any file IO
  // (App.vue awaits this first). Returns whether a workspace is active; when not,
  // the app shows the welcome page.
  async function load(): Promise<boolean> {
    const result = await initNotesRoot()
    sync()
    firstStart.value = isFirstStart()
    missing.value = result.kind === 'missing' ? result.workspace : null
    unavailable.value = result.kind === 'unavailable' ? { workspace: result.workspace, problem: result.problem } : null
    void checkLocation(false)
    return result.kind === 'ready'
  }

  // Check where the active workspace is, and with `notice` show the toast when it's a
  // risky place. Runs in the background: the answer may come after a switch, so it's only
  // used for the workspace it was asked about.
  async function checkLocation(notice: boolean) {
    const root = path.value
    const risk = root === null ? null : await workspaceLocationRisk(root)
    if (path.value !== root) return
    locationRisk.value = risk
    locationNotice.value = notice && risk !== null
  }

  function closeLocationNotice() {
    locationNotice.value = false
  }

  // After the active workspace changed: mirror it and reload the app's data. `notice`:
  // whether to show the toast if it's in a risky place (see locationNotice).
  async function activated(notice: boolean) {
    sync()
    missing.value = null
    unavailable.value = null
    locationRisk.value = null
    locationNotice.value = false
    void checkLocation(notice)
    await onRootChanged()
  }

  // Whether `folder` is a risky place for a workspace, for the warning before one is
  // created there. Null when it looks fine.
  function folderRisk(folder: string): Promise<LocationRisk | null> {
    return workspaceLocationRisk(folder)
  }

  // The folder the welcome page suggests for a new workspace (Documents).
  function defaultParent(): Promise<string> {
    return defaultWorkspaceParent()
  }

  // The native folder picker. Null when cancelled or outside Tauri.
  async function pickFolder(title: string, defaultPath?: string): Promise<string | null> {
    if (!isTauri()) return null
    const selected = await open({ directory: true, multiple: false, title, defaultPath: defaultPath || undefined })
    // Cancelled (null) or, defensively, a multi-selection array, ignore both.
    return typeof selected === 'string' ? selected : null
  }

  // Create a workspace named `name` in `parent` and make it active. Returns what
  // went wrong, or the route to open: what onCreated added, else the home page. The
  // workspace is there either way once onCreated runs, so its failing is only logged.
  async function create(parent: string, name: string): Promise<CreateOutcome> {
    const result = await createWorkspace(parent, name)
    if (result.kind === 'error') return { kind: 'error', message: result.message }
    await activated(false)

    let route: string | null = null
    try {
      route = await onCreated()
    } catch (err) {
      console.error('[workspace] failed to add the new workspace\'s pages:', err)
    }
    return { kind: 'created', route: route ?? '/' }
  }

  // Pick a folder and open the workspace in it. A folder that isn't a workspace
  // changes nothing; the caller shows why. A damaged one is named in `unavailable`, so the
  // welcome page offers to restore its backup.
  async function openExisting(): Promise<OpenOutcome> {
    const selected = await pickFolder(i18n.global.t('workspace.open.pickerTitle'))
    if (selected === null) return { kind: 'cancelled' }

    const result = await openWorkspace(selected)
    if (result.kind === 'not-a-workspace') return { kind: 'not-a-workspace', folder: folderName(selected) }
    if (result.kind === 'unavailable' && result.problem.code === 'damaged') {
      const workspace = workspaces.value.find((w) => w.path === selected) ?? { path: selected, name: folderName(selected) }
      missing.value = null
      unavailable.value = { workspace, problem: result.problem }
      return { kind: 'damaged' }
    }
    if (result.kind === 'unavailable') return { kind: 'unavailable', folder: folderName(selected), problem: result.problem }

    await activated(true)
    return { kind: 'opened' }
  }

  // "Find it…" on the missing-workspace notice: open the workspace from its new
  // folder, then drop the old, missing entry from the list.
  async function findMissing(): Promise<OpenOutcome> {
    const lost = missing.value
    const outcome = await openExisting()
    if (outcome.kind === 'opened' && lost && lost.path !== path.value) {
      await forgetWorkspace(lost.path)
      sync()
    }
    return outcome
  }

  // Switch to a remembered workspace. Returns false when its folder is gone or it
  // couldn't be opened: the active workspace stays, and `missing` or `unavailable` names
  // it for the welcome page.
  async function switchTo(root: string): Promise<boolean> {
    if (root === path.value) return true
    if (!isTauri()) return false

    const result = await switchWorkspace(root)
    if (result.kind !== 'switched') {
      const workspace = workspaces.value.find((w) => w.path === root) ?? { path: root, name: folderName(root) }
      missing.value = result.kind === 'missing' ? workspace : null
      unavailable.value = result.kind === 'unavailable' ? { workspace, problem: result.problem } : null
      return false
    }

    await activated(true)
    return true
  }

  // "Restore backup" on the notice for a damaged workspace: put the backup it names in
  // place of the database, then open the workspace.
  async function restoreBackup(): Promise<RestoreOutcome> {
    const current = unavailable.value
    if (current?.problem.code !== 'damaged' || current.problem.backup === null) return { kind: 'not-opened' }
    const error = await restoreWorkspaceBackup(current.workspace.path, current.problem.backup.name)
    if (error !== null) return { kind: 'error', message: i18n.global.t('workspace.restoreFailed', { error }) }
    return (await switchTo(current.workspace.path)) ? { kind: 'opened' } : { kind: 'not-opened' }
  }

  // "Back up workspace" (Settings): pick a folder and back the active workspace up into a
  // new folder in it, with its media files, themes and templates when `withFiles`.
  async function backUp(withFiles: boolean): Promise<BackupOutcome> {
    const parent = await pickFolder(i18n.global.t('settings.backup.pickerTitle'))
    if (parent === null) return { kind: 'cancelled' }
    try {
      return { kind: 'saved', folder: await backupWorkspace(parent, withFiles) }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      return { kind: 'error', message: i18n.global.t('settings.backup.failed', { error }) }
    }
  }

  // Rename the active workspace (Settings). Returns what's wrong with the name, or
  // null once it's saved.
  async function rename(name: string): Promise<string | null> {
    const error = await renameWorkspace(name)
    if (error === null) sync()
    return error
  }

  // User action: turn the update check at startup on or off.
  async function setCheckForUpdates(value: boolean): Promise<void> {
    checkForUpdates.value = value
    try {
      await saveCheckForUpdates(value)
    } catch (err) {
      console.error('[config.json] failed to save the update setting:', err)
    }
  }

  // Forget the missing-workspace notice, so the welcome page opens on its start view
  // ("Add workspace").
  function clearMissing() {
    missing.value = null
  }

  // Take a workspace off the saved list (config.json) without touching its folder on
  // disk. The active workspace can't be removed.
  async function remove(root: string): Promise<void> {
    if (root === path.value) return
    await forgetWorkspace(root)
    sync()
    if (missing.value?.path === root) missing.value = null
    if (unavailable.value?.workspace.path === root) unavailable.value = null
  }

  return {
    path,
    workspaces,
    missing,
    unavailable,
    locationRisk,
    locationNotice,
    closeLocationNotice,
    folderRisk,
    checkForUpdates,
    firstStart,
    activeName,
    configure,
    startRoute,
    load,
    defaultParent,
    pickFolder,
    create,
    openExisting,
    findMissing,
    switchTo,
    restoreBackup,
    backUp,
    rename,
    setCheckForUpdates,
    clearMissing,
    remove,
  }
})
