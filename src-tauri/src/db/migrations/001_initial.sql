-- Schema version 1: the first workspace database. Runs in one transaction (see migrate in
-- ../mod.rs), which also sets `user_version`, so it must not set it itself.
--
-- Timestamps are Unix milliseconds in UTC, set by Rust. JSON columns hold text that the
-- app checks when it reads it.

-- Workspace-level key-value data: 'name', 'created_at', later e.g. 'device_id'.
CREATE TABLE workspace_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

-- One row per page: its metadata and its place in the tree. Small rows, read whole at
-- startup. Keeps the implicit rowid on purpose: an FTS5 table can only point at an integer
-- key, so search (a later feature) needs it.
CREATE TABLE pages (
  uuid             TEXT PRIMARY KEY,
  type             TEXT NOT NULL CHECK (type IN ('note', 'whiteboard')),
  title            TEXT NOT NULL,
  icon             TEXT,
  banner_media     TEXT REFERENCES media(uuid) ON DELETE SET NULL,
  banner_offset_y  REAL,
  -- NULL at the tree root. Deleting a page deletes its whole subtree.
  parent_uuid      TEXT REFERENCES pages(uuid) ON DELETE CASCADE CHECK (parent_uuid IS NOT uuid),
  -- Fractional index: the page's place among its siblings, compared as text.
  sort_key         TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  -- Last change to the content or the metadata. Moves, favourites and opening don't count.
  updated_at       INTEGER NOT NULL
);
CREATE INDEX pages_by_parent ON pages(parent_uuid, sort_key);

-- The body of each page: a note's TipTap document or a whiteboard's scene, as JSON. This
-- table and embedded_boards keep the implicit rowid: their rows are large, and SQLite reads
-- and writes large rows far faster in a rowid table than in a WITHOUT ROWID one.
CREATE TABLE page_contents (
  page_uuid       TEXT PRIMARY KEY REFERENCES pages(uuid) ON DELETE CASCADE,
  content         TEXT NOT NULL,
  -- The format version of `content`, so an old format can be recognised and upgraded.
  content_version INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

-- Whiteboard blocks embedded in notes. Each belongs to the note it's in.
CREATE TABLE embedded_boards (
  uuid            TEXT PRIMARY KEY,
  page_uuid       TEXT NOT NULL REFERENCES pages(uuid) ON DELETE CASCADE,
  scene           TEXT NOT NULL,
  content_version INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);
CREATE INDEX embedded_boards_by_page ON embedded_boards(page_uuid);

-- Which pages reference which (page-reference blocks). Grouped by source, as a page's save
-- replaces its own links. The second index answers "what links here" (backlinks).
CREATE TABLE page_links (
  source_uuid TEXT NOT NULL REFERENCES pages(uuid) ON DELETE CASCADE,
  target_uuid TEXT NOT NULL REFERENCES pages(uuid) ON DELETE CASCADE,
  PRIMARY KEY (source_uuid, target_uuid)
) WITHOUT ROWID;
CREATE INDEX page_links_by_target ON page_links(target_uuid);

-- Every media file the workspace owns, stored as media/<kind>/<uuid>.<ext>.
CREATE TABLE media (
  uuid          TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('image', 'pdf', 'html')),
  ext           TEXT NOT NULL,
  size          INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  -- When the last page stopped using the file, or NULL while one uses it. Unused files are
  -- deleted only after a grace period, so undo can still bring them back.
  unused_since  INTEGER
) WITHOUT ROWID;

-- Which page uses which media file, including the banner and the images in its embedded
-- boards. A page's save replaces its whole set.
CREATE TABLE media_refs (
  media_uuid TEXT NOT NULL REFERENCES media(uuid) ON DELETE CASCADE,
  page_uuid  TEXT NOT NULL REFERENCES pages(uuid) ON DELETE CASCADE,
  PRIMARY KEY (media_uuid, page_uuid)
) WITHOUT ROWID;
CREATE INDEX media_refs_by_page ON media_refs(page_uuid);

CREATE TABLE favourites (
  page_uuid TEXT PRIMARY KEY REFERENCES pages(uuid) ON DELETE CASCADE,
  sort_key  TEXT NOT NULL
) WITHOUT ROWID;

-- One row per setting, the value as JSON. A broken value resets only that setting.
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

-- Tables starting with `local_` hold the state of this device, not workspace data. A sync
-- feature must never sync them.

CREATE TABLE local_recents (
  page_uuid TEXT PRIMARY KEY REFERENCES pages(uuid) ON DELETE CASCADE,
  opened_at INTEGER NOT NULL
) WITHOUT ROWID;

-- How an editor was last looking at a page, as JSON, e.g. a board's camera.
CREATE TABLE local_page_views (
  page_uuid TEXT PRIMARY KEY REFERENCES pages(uuid) ON DELETE CASCADE,
  view      TEXT NOT NULL
) WITHOUT ROWID;

-- Other device state by key, as JSON: 'tabs', later e.g. the tree's collapsed pages.
CREATE TABLE local_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;
