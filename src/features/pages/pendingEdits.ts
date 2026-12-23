// Edits an open editor hasn't saved yet. Editors save a moment after the last change, so
// what was just written isn't in the workspace store, where a search looks for it.

const savers = new Set<() => Promise<void>>()

// Registers how an open editor saves its edits right away. Returns a function that removes it.
export function trackPendingEdits(save: () => Promise<void>): () => void {
  savers.add(save)
  return () => {
    savers.delete(save)
  }
}

// Saves what every open editor hasn't saved yet. A save that fails is only logged, so it
// doesn't keep whoever waits for this from going on.
export async function savePendingEdits(): Promise<void> {
  const results = await Promise.allSettled([...savers].map((save) => save()))
  for (const result of results) {
    if (result.status === 'rejected') console.error('[page] failed to save pending edits:', result.reason)
  }
}
