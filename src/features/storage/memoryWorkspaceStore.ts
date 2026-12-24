// -----------------------------------------------------------------------
// A workspace kept in memory, for the browser demo (which has no file system) and for
// unit tests. It follows the same rules as the workspace database (see
// workspaceStore.ts), so code tested against it behaves the same on the desktop. When
// the two disagree, the database is right and this is the bug.
//
// It knows which media files are registered, but not which pages use them: there are no
// files to delete, so it never collects any.
//
// Nothing is kept: a reload starts empty.
// -----------------------------------------------------------------------

import type {
  ContentSave,
  Favourite,
  JsonValue,
  LoadedBoard,
  MediaKind,
  NewMedia,
  NewPage,
  PageLoad,
  PageMetaPatch,
  PageRow,
  SearchHit,
  StoredBoard,
  WorkspaceStore,
} from './workspaceStore'
import { MEDIA_KINDS } from './workspaceStore'
import { searchPagesIn } from './memorySearch'
import { isMediaExt, isMediaUuid, splitMediaName } from './mediaName'

interface MemoryPage {
  row: PageRow
  content: string
  contentVersion: number
}

interface MemoryBoard extends StoredBoard {
  pageUuid: string
}

interface MemoryMedia {
  kind: MediaKind
  ext: string
}

export interface MemoryWorkspaceStoreOptions {
  // The clock, in Unix milliseconds. Tests pass their own.
  now?: () => number
}

// Compares sort keys as SQLite compares text: code unit by code unit.
const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

const copyRow = (row: PageRow): PageRow => ({ ...row, banner: row.banner && { ...row.banner } })

// A JSON value as it would come back from the database: serialized and parsed.
const toJson = (value: JsonValue): string => JSON.stringify(value)
const fromJson = (text: string): JsonValue => JSON.parse(text) as JsonValue

export class MemoryWorkspaceStore implements WorkspaceStore {
  private readonly now: () => number

  private readonly pages = new Map<string, MemoryPage>()
  private readonly boards = new Map<string, MemoryBoard>()
  private readonly links = new Map<string, Set<string>>()
  private readonly media = new Map<string, MemoryMedia>()
  private readonly favourites = new Map<string, string>()
  private readonly recents = new Map<string, number>()
  private readonly views = new Map<string, string>()
  private readonly localState = new Map<string, string>()
  private readonly settings = new Map<string, string>()

  constructor(options: MemoryWorkspaceStoreOptions = {}) {
    this.now = options.now ?? Date.now
  }

  // ---------------------------------------------------------------------
  // Pages and the tree
  // ---------------------------------------------------------------------

  async loadTree(): Promise<PageRow[]> {
    return [...this.pages.values()].map((page) => copyRow(page.row))
  }

  async loadPageRow(uuid: string): Promise<PageRow | null> {
    const page = this.pages.get(uuid)
    return page ? copyRow(page.row) : null
  }

  async createPage(page: NewPage): Promise<PageRow | null> {
    if (this.pages.has(page.uuid)) throw new Error(`page ${page.uuid} already exists`)
    if (page.parentUuid !== null && !this.pages.has(page.parentUuid)) return null
    this.checkBanner(page.banner)
    for (const board of page.boards ?? []) {
      if (this.boards.has(board.uuid)) throw new Error(`board ${board.uuid} already exists`)
    }

    const now = this.now()
    const row: PageRow = {
      uuid: page.uuid,
      type: page.type,
      title: page.title,
      icon: page.icon ?? null,
      banner: page.banner ? { ...page.banner } : null,
      parentUuid: page.parentUuid,
      sortKey: page.sortKey,
      createdAt: now,
      updatedAt: now,
    }
    this.pages.set(page.uuid, { row, content: page.content, contentVersion: page.contentVersion })
    for (const board of page.boards ?? []) {
      this.boards.set(board.uuid, { pageUuid: page.uuid, scene: board.scene, contentVersion: board.contentVersion })
    }
    this.setLinks(page.uuid, page.links)
    return copyRow(row)
  }

  async updatePageMeta(uuid: string, patch: PageMetaPatch): Promise<PageRow | null> {
    const page = this.pages.get(uuid)
    if (!page) return null
    if (patch.banner !== undefined) this.checkBanner(patch.banner)

    if (patch.title !== undefined) page.row.title = patch.title
    if (patch.icon !== undefined) page.row.icon = patch.icon
    if (patch.banner !== undefined) page.row.banner = patch.banner && { ...patch.banner }
    page.row.updatedAt = this.now()
    return copyRow(page.row)
  }

  async movePage(uuid: string, parentUuid: string | null, sortKey: string): Promise<boolean> {
    const page = this.pages.get(uuid)
    if (!page) return false
    if (parentUuid !== null) {
      if (!this.pages.has(parentUuid)) return false
      // The new parent mustn't be the page itself or below it.
      for (let at: string | null = parentUuid; at !== null; at = this.pages.get(at)!.row.parentUuid) {
        if (at === uuid) return false
      }
    }
    page.row.parentUuid = parentUuid
    page.row.sortKey = sortKey
    return true
  }

  async deletePage(uuid: string): Promise<string[]> {
    if (!this.pages.has(uuid)) return []

    const deleted = [uuid]
    for (let i = 0; i < deleted.length; i++) {
      for (const page of this.pages.values()) {
        if (page.row.parentUuid === deleted[i]) deleted.push(page.row.uuid)
      }
    }

    const removed = new Set(deleted)
    for (const pageUuid of deleted) {
      this.pages.delete(pageUuid)
      this.links.delete(pageUuid)
      this.favourites.delete(pageUuid)
      this.recents.delete(pageUuid)
      this.views.delete(pageUuid)
    }
    for (const targets of this.links.values()) {
      for (const target of targets) if (removed.has(target)) targets.delete(target)
    }
    for (const [boardUuid, board] of this.boards) {
      if (removed.has(board.pageUuid)) this.boards.delete(boardUuid)
    }
    return deleted
  }

  // ---------------------------------------------------------------------
  // Content
  // ---------------------------------------------------------------------

  async loadPage(uuid: string): Promise<PageLoad> {
    const page = this.pages.get(uuid)
    if (!page) return { status: 'missing' }
    return { status: 'ok', page: copyRow(page.row), content: page.content, contentVersion: page.contentVersion }
  }

  async savePageContent(uuid: string, save: ContentSave): Promise<boolean> {
    const page = this.pages.get(uuid)
    if (!page) return false

    page.content = save.content
    page.contentVersion = save.contentVersion
    page.row.updatedAt = this.now()
    this.setLinks(uuid, save.links)
    return true
  }

  async savePageLinks(uuid: string, links: string[]): Promise<boolean> {
    if (!this.pages.has(uuid)) return false
    this.setLinks(uuid, links)
    return true
  }

  async loadLinks(): Promise<Record<string, string[]>> {
    const result: Record<string, string[]> = {}
    for (const [source, targets] of this.links) {
      if (targets.size > 0) result[source] = [...targets].sort(byKey)
    }
    return result
  }

  // ---------------------------------------------------------------------
  // Boards embedded in notes
  // ---------------------------------------------------------------------

  async loadBoard(uuid: string): Promise<LoadedBoard | null> {
    const board = this.boards.get(uuid)
    return board ? { scene: board.scene, contentVersion: board.contentVersion, pageUuid: board.pageUuid } : null
  }

  async saveBoard(pageUuid: string, uuid: string, board: StoredBoard): Promise<boolean> {
    const page = this.pages.get(pageUuid)
    if (!page) return false
    const existing = this.boards.get(uuid)
    if (existing && existing.pageUuid !== pageUuid) return false

    this.boards.set(uuid, { pageUuid, scene: board.scene, contentVersion: board.contentVersion })
    page.row.updatedAt = this.now()
    return true
  }

  async deleteBoardsExcept(pageUuid: string, keep: string[]): Promise<void> {
    const kept = new Set(keep)
    for (const [uuid, board] of this.boards) {
      if (board.pageUuid === pageUuid && !kept.has(uuid)) this.boards.delete(uuid)
    }
  }

  // ---------------------------------------------------------------------
  // Search
  // ---------------------------------------------------------------------

  async searchPages(typed: string, limit: number): Promise<SearchHit[]> {
    const pages = [...this.pages.values()].map(({ row, content }) => {
      const scenes = [...this.boards.values()].filter((board) => board.pageUuid === row.uuid).map((board) => board.scene)
      return { uuid: row.uuid, title: row.title, contents: [content, ...scenes] }
    })
    return searchPagesIn(pages, typed, limit)
  }

  // ---------------------------------------------------------------------
  // Favourites
  // ---------------------------------------------------------------------

  async loadFavourites(): Promise<Favourite[]> {
    return [...this.favourites].sort(([, a], [, b]) => byKey(a, b)).map(([uuid, sortKey]) => ({ uuid, sortKey }))
  }

  async addFavourite(uuid: string, sortKey: string): Promise<boolean> {
    if (!this.pages.has(uuid)) return false
    this.favourites.set(uuid, sortKey)
    return true
  }

  async removeFavourite(uuid: string): Promise<void> {
    this.favourites.delete(uuid)
  }

  // ---------------------------------------------------------------------
  // Device state
  // ---------------------------------------------------------------------

  // Most recent first. Opens in the same millisecond keep the order they were recorded
  // in: the Map keeps insertion order, and recordOpen re-inserts.
  private recentsInOrder(): string[] {
    return [...this.recents].reverse().sort(([, a], [, b]) => b - a).map(([uuid]) => uuid)
  }

  async loadRecents(limit: number): Promise<string[]> {
    return this.recentsInOrder().slice(0, limit)
  }

  async recordOpen(uuid: string, keep: number): Promise<void> {
    if (!this.pages.has(uuid)) return
    this.recents.delete(uuid)
    this.recents.set(uuid, this.now())
    for (const old of this.recentsInOrder().slice(keep)) this.recents.delete(old)
  }

  async loadPageView(uuid: string): Promise<JsonValue | null> {
    const view = this.views.get(uuid)
    return view === undefined ? null : fromJson(view)
  }

  async savePageView(uuid: string, view: JsonValue): Promise<boolean> {
    if (!this.pages.has(uuid)) return false
    this.views.set(uuid, toJson(view))
    return true
  }

  async loadLocalState(key: string): Promise<JsonValue | null> {
    const value = this.localState.get(key)
    return value === undefined ? null : fromJson(value)
  }

  async saveLocalState(key: string, value: JsonValue): Promise<void> {
    this.localState.set(key, toJson(value))
  }

  // ---------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------

  async loadSettings(): Promise<Record<string, JsonValue>> {
    return Object.fromEntries([...this.settings].map(([key, value]) => [key, fromJson(value)]))
  }

  async saveSettings(settings: Record<string, JsonValue>): Promise<void> {
    for (const [key, value] of Object.entries(settings)) this.settings.set(key, toJson(value))
  }

  // ---------------------------------------------------------------------
  // Media
  // ---------------------------------------------------------------------

  async registerMedia(media: NewMedia): Promise<void> {
    if (!isMediaUuid(media.uuid) || !(MEDIA_KINDS as readonly string[]).includes(media.kind) || !isMediaExt(media.ext)) {
      throw new Error(`not a media file: ${media.uuid}.${media.ext} (${media.kind})`)
    }
    if (!this.media.has(media.uuid)) this.media.set(media.uuid, { kind: media.kind, ext: media.ext })
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  // A banner must name a registered image, as the database's foreign key does.
  private checkBanner(banner: { file: string } | null | undefined) {
    if (!banner) return
    const name = splitMediaName(banner.file)
    const media = name && this.media.get(name.uuid)
    if (media?.kind !== 'image' || media.ext !== name?.ext) {
      throw new Error(`banner image ${banner.file} is unknown`)
    }
  }

  // Replaces a page's links, keeping only targets that exist and aren't the page itself.
  private setLinks(source: string, targets: Iterable<string>) {
    const kept = new Set([...targets].filter((target) => target !== source && this.pages.has(target)))
    if (kept.size > 0) this.links.set(source, kept)
    else this.links.delete(source)
  }
}
