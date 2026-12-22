import { activeWorkspaceStore } from './activeStore'
import type { WorkspaceStore } from './workspaceStore'

// Favourites, device state and settings are saved without making anyone wait for it.
// The desktop store sends each call to the workspace that is open when it arrives, so a
// write still under way when the workspace changes could land in the next one. The
// workspace feature waits for these before it switches (see settleBackgroundWrites).

const pending = new Set<Promise<void>>()

// Runs `write` against the open workspace's store, now, without waiting for it. A failure
// is logged as failing to save `what`.
export function writeInBackground(what: string, write: (store: WorkspaceStore) => Promise<unknown>): void {
  let store: WorkspaceStore
  try {
    store = activeWorkspaceStore()
  } catch (err) {
    console.error(`Failed to save ${what}:`, err)
    return
  }

  const done = Promise.resolve()
    .then(() => write(store))
    .then(() => {}, (err: unknown) => console.error(`Failed to save ${what}:`, err))
  pending.add(done)
  void done.then(() => pending.delete(done))
}

// Resolves once every write started so far has finished, either way.
export async function settleBackgroundWrites(): Promise<void> {
  await Promise.all(pending)
}
