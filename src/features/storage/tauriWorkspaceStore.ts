// -----------------------------------------------------------------------
// The workspace store on the desktop: the workspace database, through the commands in
// src-tauri/src. Rust holds the open database and checks every rule (see
// workspaceStore.ts); this only carries the calls across.
//
// The methods whose data is still kept in files elsewhere aren't backed by the database
// yet. They reject, so a caller that reaches one too early fails loudly rather than
// quietly losing data.
// -----------------------------------------------------------------------

import { invoke } from '@tauri-apps/api/core'
import type {
  ContentSave,
  JsonValue,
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

  // ---- Not in the database yet ----

  loadPage(_uuid: string): Promise<PageLoad> {
    return notYet('loadPage')
  }

  savePageContent(_uuid: string, _save: ContentSave): Promise<boolean> {
    return notYet('savePageContent')
  }

  loadLinks(): Promise<Record<string, string[]>> {
    return notYet('loadLinks')
  }

  loadBoard(_uuid: string): Promise<StoredBoard | null> {
    return notYet('loadBoard')
  }

  saveBoard(_pageUuid: string, _uuid: string, _board: StoredBoard): Promise<boolean> {
    return notYet('saveBoard')
  }

  deleteBoardsExcept(_pageUuid: string, _keep: string[]): Promise<void> {
    return notYet('deleteBoardsExcept')
  }

  loadFavourites(): Promise<string[]> {
    return notYet('loadFavourites')
  }

  addFavourite(_uuid: string, _sortKey: string): Promise<boolean> {
    return notYet('addFavourite')
  }

  removeFavourite(_uuid: string): Promise<void> {
    return notYet('removeFavourite')
  }

  loadRecents(_limit: number): Promise<string[]> {
    return notYet('loadRecents')
  }

  recordOpen(_uuid: string, _keep: number): Promise<void> {
    return notYet('recordOpen')
  }

  loadPageView(_uuid: string): Promise<JsonValue | null> {
    return notYet('loadPageView')
  }

  savePageView(_uuid: string, _view: JsonValue): Promise<boolean> {
    return notYet('savePageView')
  }

  loadLocalState(_key: string): Promise<JsonValue | null> {
    return notYet('loadLocalState')
  }

  saveLocalState(_key: string, _value: JsonValue): Promise<void> {
    return notYet('saveLocalState')
  }

  loadSettings(): Promise<Record<string, JsonValue>> {
    return notYet('loadSettings')
  }

  saveSettings(_settings: Record<string, JsonValue>): Promise<void> {
    return notYet('saveSettings')
  }

  registerMedia(_media: NewMedia): Promise<void> {
    return notYet('registerMedia')
  }

  collectUnusedMedia(_graceMs: number): Promise<UnusedMedia[]> {
    return notYet('collectUnusedMedia')
  }
}
