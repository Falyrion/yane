// -----------------------------------------------------------------------
// A workspace kept in memory, for the browser demo (which has no file system) and for
// unit tests. It follows the same rules as the workspace database (see
// workspaceStore.ts), so code tested against it behaves the same on the desktop. When
// the two disagree, the database is right and this is the bug.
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
  StoredBoard,
  UnusedMedia,
  WorkspaceStore,
} from './workspaceStore'

interface MemoryPage {
  row: PageRow
  content: string
  contentVersion: number
  // The media its content uses. The page's refs are these plus its banner.
  contentMedia: Set<string>
}

interface MemoryBoard extends StoredBoard {
  pageUuid: string
}

interface MemoryMedia {
  kind: MediaKind
  ext: string
  unusedSince: number | null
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
  private readonly refs = new Map<string, Set<string>>()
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
    this.pages.set(page.uuid, { row, content: page.content, contentVersion: page.contentVersion, contentMedia: new Set() })
    for (const board of page.boards ?? []) {
      this.boards.set(board.uuid, { pageUuid: page.uuid, scene: board.scene, contentVersion: board.contentVersion })
    }
    this.setLinks(page.uuid, page.links)
    this.setContentMedia(page.uuid, page.media)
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
    this.updateRefs(uuid)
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
    const touchedMedia = new Set<string>()
    for (const pageUuid of deleted) {
      this.pages.delete(pageUuid)
      this.links.delete(pageUuid)
      this.favourites.delete(pageUuid)
      this.recents.delete(pageUuid)
      this.views.delete(pageUuid)
      for (const mediaUuid of this.refs.get(pageUuid) ?? []) touchedMedia.add(mediaUuid)
      this.refs.delete(pageUuid)
    }
    for (const targets of this.links.values()) {
      for (const target of targets) if (removed.has(target)) targets.delete(target)
    }
    for (const [boardUuid, board] of this.boards) {
      if (removed.has(board.pageUuid)) this.boards.delete(boardUuid)
    }
    this.refreshUsage(touchedMedia)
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
    this.setContentMedia(uuid, save.media)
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
    if (!this.pages.has(pageUuid)) return false
    const existing = this.boards.get(uuid)
    if (existing && existing.pageUuid !== pageUuid) return false

    this.boards.set(uuid, { pageUuid, scene: board.scene, contentVersion: board.contentVersion })
    return true
  }

  async deleteBoardsExcept(pageUuid: string, keep: string[]): Promise<void> {
    const kept = new Set(keep)
    for (const [uuid, board] of this.boards) {
      if (board.pageUuid === pageUuid && !kept.has(uuid)) this.boards.delete(uuid)
    }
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
    if (this.media.has(media.uuid)) throw new Error(`media ${media.uuid} already exists`)
    this.media.set(media.uuid, { kind: media.kind, ext: media.ext, unusedSince: this.now() })
  }

  async collectUnusedMedia(graceMs: number): Promise<UnusedMedia[]> {
    const cutoff = this.now() - graceMs
    const collected: UnusedMedia[] = []
    for (const [uuid, media] of this.media) {
      if (media.unusedSince === null || media.unusedSince > cutoff) continue
      this.media.delete(uuid)
      collected.push({ uuid, kind: media.kind, ext: media.ext })
    }
    return collected
  }

  // ---------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------

  // A banner must name a media file the store knows, as the database's foreign key does.
  private checkBanner(banner: { media: string } | null | undefined) {
    if (banner && !this.media.has(banner.media)) throw new Error(`banner media ${banner.media} is unknown`)
  }

  // Replaces a page's links, keeping only targets that exist and aren't the page itself.
  private setLinks(source: string, targets: Iterable<string>) {
    const kept = new Set([...targets].filter((target) => target !== source && this.pages.has(target)))
    if (kept.size > 0) this.links.set(source, kept)
    else this.links.delete(source)
  }

  // Replaces the media a page's content uses, keeping only files the store knows.
  private setContentMedia(uuid: string, media: Iterable<string>) {
    this.pages.get(uuid)!.contentMedia = new Set([...media].filter((m) => this.media.has(m)))
    this.updateRefs(uuid)
  }

  // Recomputes a page's refs (its content's media plus its banner) and the usage of every
  // file that gained or lost one.
  private updateRefs(uuid: string) {
    const page = this.pages.get(uuid)!
    const next = new Set(page.contentMedia)
    if (page.row.banner) next.add(page.row.banner.media)

    const previous = this.refs.get(uuid) ?? new Set<string>()
    this.refs.set(uuid, next)
    this.refreshUsage(new Set([...previous, ...next]))
  }

  // A file in use has no `unusedSince`. One that just lost its last use gets the time
  // now; one that was already unused keeps its time, so its grace period isn't restarted.
  private refreshUsage(mediaUuids: Iterable<string>) {
    const now = this.now()
    for (const mediaUuid of mediaUuids) {
      const media = this.media.get(mediaUuid)
      if (!media) continue
      const used = [...this.refs.values()].some((refs) => refs.has(mediaUuid))
      if (used) media.unusedSince = null
      else media.unusedSince ??= now
    }
  }
}
