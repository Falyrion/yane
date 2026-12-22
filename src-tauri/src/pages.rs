// Pages and the page tree in the workspace database: loading the tree, creating, changing,
// moving and deleting pages. The rules are those of the WebView's workspace store
// (src/features/storage/workspaceStore.ts), which the in-memory store there follows too:
//  - A page's own data goes with it: deleting a page deletes its whole subtree, and the
//    schema's cascades take its content, boards, links, favourite, recent and view along.
//  - Writes to a page that is gone report false (or null) and change nothing.
//  - Links and media refs to pages or files that don't exist are dropped, not refused.
//  - Times are set here, never by the WebView.
//
// Every change runs in one transaction, so a page is never half created or half deleted.
// The functions take the connection and the time, so the tests can run them directly; the
// commands at the end only add the open workspace and the clock.

use crate::workspace::{WorkspaceError, with_open_workspace};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::BTreeSet;

// The page types the schema's CHECK on pages.type accepts.
const PAGE_TYPES: [&str; 2] = ["note", "whiteboard"];

// Sort keys are fractional indexes made of the digits 0-9, A-Z and a-z (see
// src/features/storage/sortKey.ts), compared as plain bytes. Keys only grow long when pages
// are put between the same two neighbours over and over; this is far beyond that.
const MAX_SORT_KEY_LEN: usize = 256;

// -----------------------------------------------------------------------------------------
// What crosses to and from the WebView
// -----------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Banner {
    pub media: String,
    pub offset_y: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRow {
    pub uuid: String,
    #[serde(rename = "type")]
    pub page_type: String,
    pub title: String,
    pub icon: Option<String>,
    pub banner: Option<Banner>,
    pub parent_uuid: Option<String>,
    pub sort_key: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewBoard {
    pub uuid: String,
    pub scene: String,
    pub content_version: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPage {
    pub uuid: String,
    #[serde(rename = "type")]
    pub page_type: String,
    pub title: String,
    #[serde(default)]
    pub icon: Option<String>,
    #[serde(default)]
    pub banner: Option<Banner>,
    pub parent_uuid: Option<String>,
    pub sort_key: String,
    pub content: String,
    pub content_version: i64,
    pub links: Vec<String>,
    pub media: Vec<String>,
    #[serde(default)]
    pub boards: Vec<NewBoard>,
}

// A change to a page's metadata. A field left out stays as it is; for icon and banner,
// null clears it. So those are Some(None) for null and None when left out.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMetaPatch {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub icon: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub banner: Option<Option<Banner>>,
}

// For a field that is there, null or not: Some(value), where value may be None.
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(deserializer: D) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

// -----------------------------------------------------------------------------------------
// Checks and helpers
// -----------------------------------------------------------------------------------------

pub(crate) fn invalid(message: impl Into<String>) -> WorkspaceError {
    WorkspaceError::InvalidInput { message: message.into() }
}

pub fn check_sort_key(key: &str) -> Result<(), WorkspaceError> {
    if key.is_empty() || key.len() > MAX_SORT_KEY_LEN || !key.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(invalid(format!("not a sort key: {key:?}")));
    }
    Ok(())
}

fn check_page_type(page_type: &str) -> Result<(), WorkspaceError> {
    if !PAGE_TYPES.contains(&page_type) {
        return Err(invalid(format!("not a page type: {page_type:?}")));
    }
    Ok(())
}

fn exists(conn: &Connection, sql: &str, key: &str) -> rusqlite::Result<bool> {
    conn.query_row(sql, [key], |row| row.get(0))
}

pub(crate) fn page_exists(conn: &Connection, uuid: &str) -> rusqlite::Result<bool> {
    exists(conn, "SELECT EXISTS (SELECT 1 FROM pages WHERE uuid = ?1)", uuid)
}

// A banner must name a media file the workspace knows, as the foreign key demands. Checked
// first, so the WebView gets a clear error rather than a failed constraint.
fn check_banner(conn: &Connection, banner: Option<&Banner>) -> Result<(), WorkspaceError> {
    if let Some(banner) = banner {
        if !exists(conn, "SELECT EXISTS (SELECT 1 FROM media WHERE uuid = ?1)", &banner.media)? {
            return Err(invalid(format!("banner media {} is unknown", banner.media)));
        }
    }
    Ok(())
}

pub(crate) fn immediate(conn: &Connection) -> rusqlite::Result<Transaction<'_>> {
    // Immediate: the write lock is taken at the start, so a transaction that reads first
    // can't fail halfway when another connection wrote in between.
    Transaction::new_unchecked(conn, TransactionBehavior::Immediate)
}

const ROW_COLUMNS: &str =
    "uuid, type, title, icon, banner_media, banner_offset_y, parent_uuid, sort_key, created_at, updated_at";

fn read_row(row: &rusqlite::Row) -> rusqlite::Result<PageRow> {
    let banner_media: Option<String> = row.get(4)?;
    let banner_offset_y: Option<f64> = row.get(5)?;
    Ok(PageRow {
        uuid: row.get(0)?,
        page_type: row.get(1)?,
        title: row.get(2)?,
        icon: row.get(3)?,
        banner: banner_media.map(|media| Banner { media, offset_y: banner_offset_y.unwrap_or(50.0) }),
        parent_uuid: row.get(6)?,
        sort_key: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

pub(crate) fn page_row(conn: &Connection, uuid: &str) -> rusqlite::Result<Option<PageRow>> {
    conn.query_row(&format!("SELECT {ROW_COLUMNS} FROM pages WHERE uuid = ?1"), [uuid], read_row)
        .optional()
}

// Replaces a page's links, keeping only targets that exist and aren't the page itself.
pub(crate) fn set_links(conn: &Connection, source: &str, targets: &[String]) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM page_links WHERE source_uuid = ?1", [source])?;
    let mut insert = conn.prepare(
        "INSERT OR IGNORE INTO page_links (source_uuid, target_uuid)
         SELECT ?1, uuid FROM pages WHERE uuid = ?2 AND uuid <> ?1",
    )?;
    for target in targets {
        insert.execute([source, target.as_str()])?;
    }
    Ok(())
}

fn media_refs_of(conn: &Connection, page: &str) -> rusqlite::Result<BTreeSet<String>> {
    let mut stmt = conn.prepare("SELECT media_uuid FROM media_refs WHERE page_uuid = ?1")?;
    let refs = stmt.query_map([page], |row| row.get(0))?.collect();
    refs
}

// Replaces the media refs of a page with the files in `media` it knows, plus the page's
// banner, which always counts as used. Then updates the usage of every file that gained or
// lost a ref.
pub(crate) fn set_media_refs(conn: &Connection, page: &str, media: &[String], now: i64) -> rusqlite::Result<()> {
    let previous = media_refs_of(conn, page)?;
    conn.execute("DELETE FROM media_refs WHERE page_uuid = ?1", [page])?;

    let banner: Option<String> =
        conn.query_row("SELECT banner_media FROM pages WHERE uuid = ?1", [page], |row| row.get(0))?;
    let mut insert = conn.prepare(
        "INSERT OR IGNORE INTO media_refs (media_uuid, page_uuid)
         SELECT uuid, ?2 FROM media WHERE uuid = ?1",
    )?;
    for media_uuid in media.iter().chain(banner.iter()) {
        insert.execute([media_uuid.as_str(), page])?;
    }

    let next = media_refs_of(conn, page)?;
    refresh_usage(conn, previous.union(&next), now)
}

// A file in use has no unused_since. One that just lost its last ref gets the time now;
// one that was already unused keeps its time, so its grace period isn't restarted.
fn refresh_usage<'a>(conn: &Connection, media: impl IntoIterator<Item = &'a String>, now: i64) -> rusqlite::Result<()> {
    let mut update = conn.prepare(
        "UPDATE media SET unused_since = CASE
             WHEN EXISTS (SELECT 1 FROM media_refs WHERE media_uuid = media.uuid) THEN NULL
             ELSE COALESCE(unused_since, ?2)
         END
         WHERE uuid = ?1",
    )?;
    for media_uuid in media {
        update.execute(params![media_uuid, now])?;
    }
    Ok(())
}

// -----------------------------------------------------------------------------------------
// The tree
// -----------------------------------------------------------------------------------------

// Every page, in no particular order.
pub fn load_tree(conn: &Connection) -> Result<Vec<PageRow>, WorkspaceError> {
    let mut stmt = conn.prepare(&format!("SELECT {ROW_COLUMNS} FROM pages"))?;
    let rows = stmt.query_map([], read_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// Creates a page with its content, boards, links and media refs. None when its parent
// doesn't exist. Refuses a uuid that is taken.
pub fn create_page(conn: &Connection, page: &NewPage, now: i64) -> Result<Option<PageRow>, WorkspaceError> {
    check_page_type(&page.page_type)?;
    check_sort_key(&page.sort_key)?;

    let tx = immediate(conn)?;
    if page_exists(&tx, &page.uuid)? {
        return Err(invalid(format!("page {} already exists", page.uuid)));
    }
    if let Some(parent) = &page.parent_uuid {
        if !page_exists(&tx, parent)? {
            return Ok(None);
        }
    }
    check_banner(&tx, page.banner.as_ref())?;
    for board in &page.boards {
        if exists(&tx, "SELECT EXISTS (SELECT 1 FROM embedded_boards WHERE uuid = ?1)", &board.uuid)? {
            return Err(invalid(format!("board {} already exists", board.uuid)));
        }
    }

    tx.execute(
        "INSERT INTO pages (uuid, type, title, icon, banner_media, banner_offset_y, parent_uuid, sort_key, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            page.uuid,
            page.page_type,
            page.title,
            page.icon,
            page.banner.as_ref().map(|b| &b.media),
            page.banner.as_ref().map(|b| b.offset_y),
            page.parent_uuid,
            page.sort_key,
            now,
        ],
    )?;
    tx.execute(
        "INSERT INTO page_contents (page_uuid, content, content_version, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![page.uuid, page.content, page.content_version, now],
    )?;
    for board in &page.boards {
        tx.execute(
            "INSERT INTO embedded_boards (uuid, page_uuid, scene, content_version, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![board.uuid, page.uuid, board.scene, board.content_version, now],
        )?;
    }
    set_links(&tx, &page.uuid, &page.links)?;
    set_media_refs(&tx, &page.uuid, &page.media, now)?;

    let row = page_row(&tx, &page.uuid)?;
    tx.commit()?;
    Ok(row)
}

// Changes a page's title, icon or banner, and counts as a change to it. None when the page
// doesn't exist.
//
// A banner that is replaced or removed loses its ref, and the new one gains one. The
// database keeps no separate list of the files the content uses, so an image that was both
// the banner and in the content counts as unused until the page's next save, which lists it
// again. The grace period covers that gap.
pub fn update_page_meta(conn: &Connection, uuid: &str, patch: &PageMetaPatch, now: i64) -> Result<Option<PageRow>, WorkspaceError> {
    let tx = immediate(conn)?;
    let Some(before) = page_row(&tx, uuid)? else { return Ok(None) };
    if let Some(banner) = &patch.banner {
        check_banner(&tx, banner.as_ref())?;
    }

    if let Some(title) = &patch.title {
        tx.execute("UPDATE pages SET title = ?2 WHERE uuid = ?1", params![uuid, title])?;
    }
    if let Some(icon) = &patch.icon {
        tx.execute("UPDATE pages SET icon = ?2 WHERE uuid = ?1", params![uuid, icon])?;
    }
    if let Some(banner) = &patch.banner {
        tx.execute(
            "UPDATE pages SET banner_media = ?2, banner_offset_y = ?3 WHERE uuid = ?1",
            params![uuid, banner.as_ref().map(|b| &b.media), banner.as_ref().map(|b| b.offset_y)],
        )?;
        let old = before.banner.map(|b| b.media);
        let new = banner.as_ref().map(|b| b.media.clone());
        if old != new {
            if let Some(old) = &old {
                tx.execute("DELETE FROM media_refs WHERE page_uuid = ?1 AND media_uuid = ?2", [uuid, old.as_str()])?;
            }
            if let Some(new) = &new {
                tx.execute("INSERT OR IGNORE INTO media_refs (media_uuid, page_uuid) VALUES (?1, ?2)", [new.as_str(), uuid])?;
            }
            refresh_usage(&tx, old.iter().chain(new.iter()), now)?;
        }
    }
    tx.execute("UPDATE pages SET updated_at = ?2 WHERE uuid = ?1", params![uuid, now])?;

    let row = page_row(&tx, uuid)?;
    tx.commit()?;
    Ok(row)
}

// Puts a page under `parent` (None for the tree root) at `sort_key`. False when the page or
// the parent doesn't exist, or when the parent is the page or below it, which would cut the
// subtree off the tree. Moving doesn't count as a change to the page.
pub fn move_page(conn: &Connection, uuid: &str, parent: Option<&str>, sort_key: &str) -> Result<bool, WorkspaceError> {
    check_sort_key(sort_key)?;

    let tx = immediate(conn)?;
    if !page_exists(&tx, uuid)? {
        return Ok(false);
    }
    if let Some(parent) = parent {
        if !page_exists(&tx, parent)? {
            return Ok(false);
        }
        // The new parent and every page above it. UNION rather than UNION ALL, so even a
        // tree that somehow had a cycle would end the walk.
        let below_itself: bool = tx.query_row(
            "WITH RECURSIVE above(uuid) AS (
                 SELECT ?1
                 UNION
                 SELECT p.parent_uuid FROM pages p JOIN above ON p.uuid = above.uuid
                 WHERE p.parent_uuid IS NOT NULL
             )
             SELECT EXISTS (SELECT 1 FROM above WHERE uuid = ?2)",
            [parent, uuid],
            |row| row.get(0),
        )?;
        if below_itself {
            return Ok(false);
        }
    }

    tx.execute(
        "UPDATE pages SET parent_uuid = ?2, sort_key = ?3 WHERE uuid = ?1",
        params![uuid, parent, sort_key],
    )?;
    tx.commit()?;
    Ok(true)
}

// Deletes a page and its whole subtree, with everything that belongs to them. Returns the
// uuids of the pages deleted, empty when the page didn't exist.
pub fn delete_page(conn: &Connection, uuid: &str, now: i64) -> Result<Vec<String>, WorkspaceError> {
    const SUBTREE: &str = "WITH RECURSIVE subtree(uuid) AS (
             SELECT uuid FROM pages WHERE uuid = ?1
             UNION
             SELECT p.uuid FROM pages p JOIN subtree ON p.parent_uuid = subtree.uuid
         )";

    let tx = immediate(conn)?;
    let deleted: Vec<String> = {
        let mut stmt = tx.prepare(&format!("{SUBTREE} SELECT uuid FROM subtree"))?;
        let uuids = stmt.query_map([uuid], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?;
        uuids
    };
    if deleted.is_empty() {
        return Ok(deleted);
    }

    // The files the deleted pages used, which may now be unused.
    let touched: BTreeSet<String> = {
        let mut stmt = tx.prepare(&format!(
            "{SUBTREE} SELECT DISTINCT media_uuid FROM media_refs WHERE page_uuid IN (SELECT uuid FROM subtree)"
        ))?;
        let media = stmt.query_map([uuid], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?;
        media
    };

    // The cascades take the subtree and everything that belongs to it.
    tx.execute("DELETE FROM pages WHERE uuid = ?1", [uuid])?;
    refresh_usage(&tx, &touched, now)?;
    tx.commit()?;
    Ok(deleted)
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

pub mod commands {
    use super::*;
    use crate::workspace::now_ms;

    #[tauri::command]
    pub async fn load_tree(app: tauri::AppHandle) -> Result<Vec<PageRow>, WorkspaceError> {
        with_open_workspace(app, |w| super::load_tree(&w.conn)).await
    }

    #[tauri::command]
    pub async fn create_page(app: tauri::AppHandle, page: NewPage) -> Result<Option<PageRow>, WorkspaceError> {
        with_open_workspace(app, move |w| super::create_page(&w.conn, &page, now_ms())).await
    }

    #[tauri::command]
    pub async fn update_page_meta(
        app: tauri::AppHandle,
        uuid: String,
        patch: PageMetaPatch,
    ) -> Result<Option<PageRow>, WorkspaceError> {
        with_open_workspace(app, move |w| super::update_page_meta(&w.conn, &uuid, &patch, now_ms())).await
    }

    #[tauri::command]
    pub async fn move_page(
        app: tauri::AppHandle,
        uuid: String,
        parent_uuid: Option<String>,
        sort_key: String,
    ) -> Result<bool, WorkspaceError> {
        with_open_workspace(app, move |w| super::move_page(&w.conn, &uuid, parent_uuid.as_deref(), &sort_key)).await
    }

    #[tauri::command]
    pub async fn delete_page(app: tauri::AppHandle, uuid: String) -> Result<Vec<String>, WorkspaceError> {
        with_open_workspace(app, move |w| super::delete_page(&w.conn, &uuid, now_ms())).await
    }
}

#[cfg(test)]
mod tests;
