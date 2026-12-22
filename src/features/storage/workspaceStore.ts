// -----------------------------------------------------------------------
// The workspace store: everything the app keeps in a workspace, behind one interface.
//
// One instance stands for one open workspace. On the desktop it talks to the workspace
// database in Rust (src-tauri/src/db); in the browser demo and in unit tests it is
// MemoryWorkspaceStore. Callers don't know which.
//
// The rules every implementation follows:
//  - A page's own data (content, boards, links, media refs, favourite, recent, view) goes
//    with it: deleting a page deletes all of it, for its whole subtree.
//  - Nothing brings a deleted page back. Writes to a page that is gone report `false`
//    (or null) and change nothing, which is how a late autosave tells it was too late.
//  - References to pages or media that don't exist are dropped from links and media
//    refs rather than failing a save: a note keeps its blocks after their target goes.
//  - Values cross as copies. JSON values (settings, device state, views) come back as
//    if serialized and parsed, so `undefined` fields are gone.
//  - Times are Unix milliseconds, set by the store, never by the caller.
//  - Real failures (the database can't be read or written) reject. "Not there" is a
//    result, never an error.
// -----------------------------------------------------------------------

// The kinds of page there are. Each opens in its own editor. The workspace database
// refuses any other (see the CHECK on pages.type in the schema).
export const PAGE_TYPES = ['note', 'whiteboard'] as const
export type PageType = typeof PAGE_TYPES[number]

// The kinds of media file there are, each in its own folder (media/<kind>/).
export const MEDIA_KINDS = ['image', 'pdf', 'html'] as const
export type MediaKind = typeof MEDIA_KINDS[number]

// A JSON value as the store keeps it.
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

// -----------------------------------------------------------------------
// Pages
// -----------------------------------------------------------------------

// A page's banner: an image in media/images/ and its vertical crop position in percent
// (0 = top, 100 = bottom).
export interface StoredBanner {
  media: string
  offsetY: number
}

// One page as the tree knows it: its metadata and its place among its siblings.
// `sortKey` is a fractional index: siblings are ordered by comparing their keys as
// plain strings (code unit by code unit, as SQLite does, not by locale).
export interface PageRow {
  uuid: string
  type: PageType
  title: string
  icon: string | null
  banner: StoredBanner | null
  parentUuid: string | null
  sortKey: string
  createdAt: number
  // Last change to the content or the metadata. Moving a page doesn't count.
  updatedAt: number
}

// What a save of a page's body carries. `links` and `media` are what the content refers
// to, as worked out by its editor, and replace the page's previous sets.
export interface ContentSave {
  content: string
  // The format version of `content`, so an older format can be recognised later.
  contentVersion: number
  // The pages it references.
  links: string[]
  // The media files it uses, by uuid, including those in its embedded boards. The
  // banner always counts as used, so it needn't be listed.
  media: string[]
}

// An embedded board a new page comes with (a page made from a template, say).
export interface NewBoard {
  uuid: string
  scene: string
  contentVersion: number
}

export interface NewPage extends ContentSave {
  uuid: string
  type: PageType
  title: string
  icon?: string | null
  banner?: StoredBanner | null
  parentUuid: string | null
  sortKey: string
  boards?: NewBoard[]
}

// A change to a page's metadata. Fields left out stay as they are; null clears them.
export interface PageMetaPatch {
  title?: string
  icon?: string | null
  banner?: StoredBanner | null
}

export type PageLoad =
  | { status: 'ok', page: PageRow, content: string, contentVersion: number }
  | { status: 'missing' }

export interface StoredBoard {
  scene: string
  contentVersion: number
}

export interface LoadedBoard extends StoredBoard {
  // The note the board is embedded in.
  pageUuid: string
}

export interface Favourite {
  uuid: string
  // Orders the favourites, as a page's sort key orders its siblings (see sortKey.ts).
  sortKey: string
}

// -----------------------------------------------------------------------
// Media
// -----------------------------------------------------------------------

// A media file that was just written to media/<kind>/<uuid>.<ext>.
export interface NewMedia {
  uuid: string
  kind: MediaKind
  ext: string
  size: number
}

// A media file the store has stopped keeping track of, whose file can now be deleted.
export interface UnusedMedia {
  uuid: string
  kind: MediaKind
  ext: string
}

// -----------------------------------------------------------------------
// The interface
// -----------------------------------------------------------------------

export interface WorkspaceStore {
  // ---- Pages and the tree ----

  // Every page, in no particular order. The caller builds the tree from `parentUuid`
  // and `sortKey`.
  loadTree(): Promise<PageRow[]>

  // Creates a page with its content, boards, links and media refs, all at once. Null
  // when its parent doesn't exist (anymore). Rejects when the uuid is taken.
  createPage(page: NewPage): Promise<PageRow | null>

  // Changes a page's title, icon or banner. Returns the page as it is now, or null when
  // it doesn't exist. Rejects when the banner's media file isn't known.
  updatePageMeta(uuid: string, patch: PageMetaPatch): Promise<PageRow | null>

  // Puts a page under `parentUuid` (null for the tree root) at `sortKey`. False when the
  // page or the parent doesn't exist, or when the parent is the page or one of its
  // descendants.
  movePage(uuid: string, parentUuid: string | null, sortKey: string): Promise<boolean>

  // Deletes a page and its whole subtree. Returns the uuids of every page deleted
  // (empty when it didn't exist).
  deletePage(uuid: string): Promise<string[]>

  // ---- Content ----

  loadPage(uuid: string): Promise<PageLoad>

  // Replaces a page's body, links and media refs. False when the page doesn't exist:
  // a save never creates a page.
  savePageContent(uuid: string, save: ContentSave): Promise<boolean>

  // Replaces only a page's links, for links set apart from a save of its body (pages an
  // import made, whose targets were made after them). Doesn't count as a change to the
  // page. False when the page doesn't exist.
  savePageLinks(uuid: string, links: string[]): Promise<boolean>

  // Every page's links, by source: { source: [targets, sorted] }. A page without links
  // has no entry.
  loadLinks(): Promise<Record<string, string[]>>

  // ---- Boards embedded in notes ----

  // Null when the board has never been saved. Board uuids are unique across the
  // workspace, so a block pasted from another note finds that note's board (see pageUuid).
  loadBoard(uuid: string): Promise<LoadedBoard | null>

  // Saves a board of the note `pageUuid`, creating it on its first save. False when the
  // note doesn't exist, or the board belongs to another page.
  saveBoard(pageUuid: string, uuid: string, board: StoredBoard): Promise<boolean>

  // Deletes the boards of `pageUuid` that aren't in `keep`.
  deleteBoardsExcept(pageUuid: string, keep: string[]): Promise<void>

  // ---- Favourites ----

  // The favourite pages, ordered by their sort keys.
  loadFavourites(): Promise<Favourite[]>

  // False when the page doesn't exist. Adding a favourite again moves it to `sortKey`.
  addFavourite(uuid: string, sortKey: string): Promise<boolean>

  removeFavourite(uuid: string): Promise<void>

  // ---- Device state (never synced) ----

  // The most recently opened pages, most recent first, at most `limit`.
  loadRecents(limit: number): Promise<string[]>

  // Records that a page was opened, keeping only the `keep` most recent. Ignored for a
  // page that doesn't exist.
  recordOpen(uuid: string, keep: number): Promise<void>

  // How an editor was last looking at a page (a board's camera). Null when not saved.
  loadPageView(uuid: string): Promise<JsonValue | null>

  // False when the page doesn't exist.
  savePageView(uuid: string, view: JsonValue): Promise<boolean>

  // Other device state by key ('tabs'). Null when not saved.
  loadLocalState(key: string): Promise<JsonValue | null>

  saveLocalState(key: string, value: JsonValue): Promise<void>

  // ---- Settings ----

  // Every saved setting by key. Settings never saved are missing.
  loadSettings(): Promise<Record<string, JsonValue>>

  // Saves the given settings and leaves the others as they are.
  saveSettings(settings: Record<string, JsonValue>): Promise<void>

  // ---- Media ----

  // Starts tracking a media file. It counts as unused until a page's save refers to it.
  registerMedia(media: NewMedia): Promise<void>

  // Stops tracking media that no page has used for at least `graceMs`, and returns it,
  // so the caller can delete the files. The grace period lets undo bring back a file
  // whose last use was deleted and saved.
  collectUnusedMedia(graceMs: number): Promise<UnusedMedia[]>
}
