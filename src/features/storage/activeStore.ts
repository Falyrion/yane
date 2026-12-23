import type { WorkspaceStore } from './workspaceStore'

// The store of the workspace that is open, set by the workspace feature when one is
// activated and cleared when it's closed. Everything that reads or writes workspace data
// goes through activeWorkspaceStore(), so it can't keep using a workspace that has been
// switched away from.

let active: WorkspaceStore | null = null

export function setActiveWorkspaceStore(store: WorkspaceStore | null): void {
  active = store
}

// The open workspace's store. Throws when no workspace is open: pages and settings are
// only shown once one is.
export function activeWorkspaceStore(): WorkspaceStore {
  if (active === null) throw new Error('No workspace is open')
  return active
}
