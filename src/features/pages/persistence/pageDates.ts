import { activeWorkspaceStore } from '@/features/storage'
import { savePendingEdits } from './pendingEdits'
import { useFilesStore } from '@/features/pages/stores/useFilesStore'

// When a page was created and last edited, Unix milliseconds.
export interface PageDates {
  createdAt: number
  updatedAt: number
}

// Reads a page's dates from the workspace store. What is on its way there is saved first, so
// an edit made just now counts. Null when the page is gone or can't be read.
export async function loadPageDates(uuid: string): Promise<PageDates | null> {
  try {
    await savePendingEdits()
    await useFilesStore().settled()
    const row = await activeWorkspaceStore().loadPageRow(uuid)
    return row && { createdAt: row.createdAt, updatedAt: row.updatedAt }
  } catch (err) {
    console.error(`[page] couldn't read the dates of ${uuid}:`, err)
    return null
  }
}
