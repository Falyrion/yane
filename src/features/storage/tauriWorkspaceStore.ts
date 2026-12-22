// -----------------------------------------------------------------------
// The workspace store on the desktop: the workspace database, through the commands in
// src-tauri/src. Rust holds the open database and checks every rule (see
// workspaceStore.ts); this only carries the calls across.
//
// The media methods aren't backed by the database yet. They reject, so a caller that
// reaches one too early fails loudly rather than quietly losing data.
// -----------------------------------------------------------------------

import { invoke } from '@tauri-apps/api/core'
import type {
  ContentSave,
  Favourite,
  JsonValue,
  LoadedBoard,
  NewMedia,
  NewPage,
  PageLoad,
  PageMetaPatch,
  PageRow,
  StoredBoard,
  UnusedMedia,
  WorkspaceStore,
} from './workspaceStore'

// A failure the Rust side reported: its code ('none-open', 'invalid-input', 'failed', ...)
// and, for some, a message.
export class WorkspaceStoreError extends Error {
  readonly code: string

  constructor(command: string, code: string, detail?: string) {
    super(`${command} failed: ${code}${detail ? ` (${detail})` : ''}`)
    this.name = 'WorkspaceStoreError'
    this.code = code
  }
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args)
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err) {
      const { code, message } = err as { code: unknown, message?: unknown }
      throw new WorkspaceStoreError(command, String(code), typeof message === 'string' ? message : undefined)
    }
    throw new WorkspaceStoreError(command, 'failed', String(err))
  }
}

function notYet(method: string): Promise<never> {
  return Promise.reject(new Error(`${method} is not kept in the workspace database yet`))
}

export class TauriWorkspaceStore implements WorkspaceStore {
  // ---- Pages and the tree ----

  loadTree(): Promise<PageRow[]> {
    return call('load_tree')
  }

  createPage(page: NewPage): Promise<PageRow | null> {
    return call('create_page', { page })
  }

  updatePageMeta(uuid: string, patch: PageMetaPatch): Promise<PageRow | null> {
    return call('update_page_meta', { uuid, patch })
  }

  movePage(uuid: string, parentUuid: string | null, sortKey: string): Promise<boolean> {
    return call('move_page', { uuid, parentUuid, sortKey })
  }

  deletePage(uuid: string): Promise<string[]> {
    return call('delete_page', { uuid })
  }

  // ---- Content ----

  loadPage(uuid: string): Promise<PageLoad> {
    return call('load_page', { uuid })
  }

  savePageContent(uuid: string, save: ContentSave): Promise<boolean> {
    return call('save_page_content', { uuid, save })
  }

  savePageLinks(uuid: string, links: string[]): Promise<boolean> {
    return call('save_page_links', { uuid, links })
  }

  loadLinks(): Promise<Record<string, string[]>> {
    return call('load_links')
  }

  // ---- Boards embedded in notes ----

  loadBoard(uuid: string): Promise<LoadedBoard | null> {
    return call('load_board', { uuid })
  }

  saveBoard(pageUuid: string, uuid: string, board: StoredBoard): Promise<boolean> {
    return call('save_board', { pageUuid, uuid, board })
  }

  deleteBoardsExcept(pageUuid: string, keep: string[]): Promise<void> {
    return call('delete_boards_except', { pageUuid, keep })
  }

  // ---- Favourites ----

  loadFavourites(): Promise<Favourite[]> {
    return call('load_favourites')
  }

  addFavourite(uuid: string, sortKey: string): Promise<boolean> {
    return call('add_favourite', { uuid, sortKey })
  }

  removeFavourite(uuid: string): Promise<void> {
    return call('remove_favourite', { uuid })
  }

  // ---- Device state ----

  loadRecents(limit: number): Promise<string[]> {
    return call('load_recents', { limit })
  }

  recordOpen(uuid: string, keep: number): Promise<void> {
    return call('record_open', { uuid, keep })
  }

  loadPageView(uuid: string): Promise<JsonValue | null> {
    return call('load_page_view', { uuid })
  }

  savePageView(uuid: string, view: JsonValue): Promise<boolean> {
    return call('save_page_view', { uuid, view })
  }

  loadLocalState(key: string): Promise<JsonValue | null> {
    return call('load_local_state', { key })
  }

  saveLocalState(key: string, value: JsonValue): Promise<void> {
    return call('save_local_state', { key, value })
  }

  // ---- Settings ----

  loadSettings(): Promise<Record<string, JsonValue>> {
    return call('load_settings')
  }

  saveSettings(settings: Record<string, JsonValue>): Promise<void> {
    return call('save_settings', { settings })
  }

  // ---- Not in the database yet ----

  registerMedia(_media: NewMedia): Promise<void> {
    return notYet('registerMedia')
  }

  collectUnusedMedia(_graceMs: number): Promise<UnusedMedia[]> {
    return notYet('collectUnusedMedia')
  }
}
