import { remove } from '@tauri-apps/plugin-fs'
import { join } from '@tauri-apps/api/path'
import { activeWorkspaceStore, settleBackgroundWrites, writeInBackground, type ContentSave, type JsonValue, type PageLoad } from '@/features/storage'
import { getNotesRoot } from '@/features/workspace'
import { isTauri } from '@/shared/platform'
import { META_VERSION, resolveContent } from '@/features/pages/model/pageFile'
import type { PageLoadResult, PageMeta } from '@/features/pages/model/pageFile'
import type { PageBanner, PageNode, PageType } from '@/features/pages/model/types'


// A page and everything it holds are in the workspace store, its media files in media/.
// Its folder, <root>/notes/<uuid>/, is only left from exports of earlier versions, which
// wrote there. Exports now go where the user picks.
const pageDir = (uuid: string) => join(getNotesRoot(), 'notes', uuid)

// -----------------------------------------------------------------------------------------------------
// Read and write pages
// -----------------------------------------------------------------------------------------------------

// What the page tree knows of a page, which is what counts for its type, title and icon.
export type TreePage = Pick<PageNode, 'type' | 'title' | 'icon'>

// A page's meta: the type, title and icon from the tree, and its banner.
export function treeMeta(page: TreePage, banner: PageBanner | null): PageMeta {
  return {
    version: META_VERSION,
    type: page.type,
    title: page.title,
    ...(page.icon ? { icon: page.icon } : {}),
    ...(banner ? { banner } : {}),
  }
}

// The save of each page's body that is still running. Saves of one page run one at a time,
// so they reach the store in the order they were made, and opening a page waits for its
// save (see loadPage).
const contentSaves = new Map<string, Promise<boolean>>()

export async function settleContentSave(uuid: string): Promise<void> {
  await contentSaves.get(uuid)?.catch(() => {})
}

// Saves a page's body with its links, after any save of the page still
// running. Resolves to false once the page is gone: the store never brings a page back.
export function savePageContent(uuid: string, save: ContentSave): Promise<boolean> {
  // Taken now: by the time an earlier save is done, the workspace may have switched.
  const store = activeWorkspaceStore()
  const saving = settleContentSave(uuid).then(() => store.savePageContent(uuid, save))
  contentSaves.set(uuid, saving)
  const clear = () => {
    if (contentSaves.get(uuid) === saving) contentSaves.delete(uuid)
  }
  saving.then(clear, clear)
  return saving
}

// Loads page `uuid` for the editor of `expectedType`. `page` is its node in the tree, null
// when the tree has no such page. The only way to open a page, so its checks can't be
// skipped: anything but 'ok' means the caller must not save over the page or clean up its
// assets. A save still running from the editor that just closed is waited for, so
// reopening a page straight away can't read what it held before that save.
export async function loadPage(
  uuid: string,
  page: TreePage | null,
  expectedType: PageType,
  options: { isValidContent: (parsed: unknown) => boolean },
): Promise<PageLoadResult> {
  if (!page) return { status: 'missing' }
  if (page.type !== expectedType) return { status: 'wrong-type' }

  await settleContentSave(uuid)
  let stored: PageLoad
  try {
    stored = await activeWorkspaceStore().loadPage(uuid)
  } catch (err) {
    console.error(`[page] couldn't read ${uuid}:`, err)
    return { status: 'unreadable' }
  }
  if (stored.status !== 'ok') return { status: 'missing' }
  if (stored.page.type !== expectedType) return { status: 'wrong-type' }

  const content = resolveContent(stored.content, options.isValidContent)
  if (content.status !== 'ok') return content
  return { status: 'ok', meta: treeMeta(page, stored.page.banner), content: content.content }
}

// How a page's editor was last looking at it, such as a board's camera. It's state of
// this device, kept in the workspace store apart from the body, so changing the view
// never counts as an edit. Only a convenience, so one that can't be read is null. A view
// still being saved is waited for, so a page opened again at once gets it back.
export async function readPageView(uuid: string): Promise<unknown> {
  try {
    await settleBackgroundWrites()
    return await activeWorkspaceStore().loadPageView(uuid)
  } catch {
    return null
  }
}

// Saves a page's view without waiting. `view` must be plain JSON data. The store ignores
// the view of a page that is gone.
export function writePageView(uuid: string, view: unknown): void {
  writeInBackground('the view', (store) => store.savePageView(uuid, view as JsonValue))
}

// Deletes a page's folder (see pageDir) by uuid. A missing folder is treated as success
// (nothing to delete) so callers can delete a tree without worrying about it.
export async function removePageFromDisk(uuid: string): Promise<boolean> {
  if (!isTauri()) return true

  try {
    await remove(await pageDir(uuid), { recursive: true })
  } catch {
    // Already gone (or never created), nothing to do.
  }
  return true
}
