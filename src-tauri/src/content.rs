// What is on a page in the workspace database: its body, the pages it links to, and the
// whiteboards embedded in it. Same rules as pages.rs (see there): a write to a page that is
// gone reports false and changes nothing, links to pages that don't exist are dropped, and
// times are set here.
//
// A page's body, its links, the refs to the media it uses (worked out in media.rs) and its
// text in the search index (search.rs) are saved in one transaction, so they always match.
// Saving or deleting an embedded board updates its note's media refs and text too, as the
// images and text on a board count for the note it's in.
// The functions take the connection and the time, so the tests can run them directly; the
// commands at the end only add the open workspace and the clock.

use crate::media::refresh_page_media;
use crate::pages::{immediate, page_exists, page_row, set_links, PageRow};
use crate::search::index_page;
use crate::workspace::{with_open_workspace, WorkspaceError};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

// -----------------------------------------------------------------------------------------
// What crosses to and from the WebView
// -----------------------------------------------------------------------------------------

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum PageLoad {
    #[serde(rename_all = "camelCase")]
    Ok { page: Box<PageRow>, content: String, content_version: i64 },
    Missing,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentSave {
    pub content: String,
    pub content_version: i64,
    pub links: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredBoard {
    pub scene: String,
    pub content_version: i64,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedBoard {
    pub scene: String,
    pub content_version: i64,
    // The page the board is embedded in.
    pub page_uuid: String,
}

// -----------------------------------------------------------------------------------------
// What follows from a page's content
// -----------------------------------------------------------------------------------------

// A page's body and its embedded boards, parsed.
pub(crate) struct PageJson {
    // None when it didn't parse.
    pub body: Option<Value>,
    pub boards: Vec<Value>,
    // Whether the body and every board parsed. If not, what they hold isn't fully known.
    pub complete: bool,
}

impl PageJson {
    pub fn read(conn: &Connection, page: &str) -> rusqlite::Result<Self> {
        let mut json = PageJson { body: None, boards: Vec::new(), complete: true };
        let body: Option<String> = conn
            .query_row("SELECT content FROM page_contents WHERE page_uuid = ?1", [page], |row| row.get(0))
            .optional()?;
        if let Some(body) = body {
            json.body = json.parse(&body);
        }

        // By uuid, so the same boards always read in the same order.
        let mut stmt = conn.prepare("SELECT scene FROM embedded_boards WHERE page_uuid = ?1 ORDER BY uuid")?;
        let mut rows = stmt.query([page])?;
        while let Some(row) = rows.next()? {
            let board = json.parse(&row.get::<_, String>(0)?);
            json.boards.extend(board);
        }
        Ok(json)
    }

    fn parse(&mut self, text: &str) -> Option<Value> {
        let value = serde_json::from_str(text).ok();
        self.complete &= value.is_some();
        value
    }
}

// Works out again what follows from a page's content, after its body or one of its boards
// changed: the media it uses and its text in the search index.
pub(crate) fn refresh_derived(conn: &Connection, page: &str, now: i64) -> rusqlite::Result<()> {
    let json = PageJson::read(conn, page)?;
    refresh_page_media(conn, page, &json, now)?;
    index_page(conn, page, &json)
}

// -----------------------------------------------------------------------------------------
// Page bodies and links
// -----------------------------------------------------------------------------------------

pub fn load_page(conn: &Connection, uuid: &str) -> Result<PageLoad, WorkspaceError> {
    let Some(page) = page_row(conn, uuid)? else { return Ok(PageLoad::Missing) };
    let body: Option<(String, i64)> = conn
        .query_row(
            "SELECT content, content_version FROM page_contents WHERE page_uuid = ?1",
            [uuid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    // Every page gets its body when it is created, so a page without one was cut short by
    // hand; it opens as missing rather than as an empty page that a save would write over.
    let Some((content, content_version)) = body else { return Ok(PageLoad::Missing) };
    Ok(PageLoad::Ok { page: Box::new(page), content, content_version })
}

// Replaces a page's body and links, with what follows from the body, and counts as a change
// to it. False when the page doesn't exist: this never creates one, so a save that comes in
// after a delete can't bring the page back.
pub fn save_page_content(conn: &Connection, uuid: &str, save: &ContentSave, now: i64) -> Result<bool, WorkspaceError> {
    let tx = immediate(conn)?;
    let changed = tx.execute(
        "UPDATE page_contents SET content = ?2, content_version = ?3, updated_at = ?4 WHERE page_uuid = ?1",
        params![uuid, save.content, save.content_version, now],
    )?;
    if changed == 0 {
        return Ok(false);
    }
    tx.execute("UPDATE pages SET updated_at = ?2 WHERE uuid = ?1", params![uuid, now])?;
    set_links(&tx, uuid, &save.links)?;
    refresh_derived(&tx, uuid, now)?;
    tx.commit()?;
    Ok(true)
}

// Replaces only a page's links, for a page whose links are set apart from its body (a page
// made by an import, whose targets are made after it). Links follow from the body, so this
// doesn't count as a change to the page. False when the page doesn't exist.
pub fn save_page_links(conn: &Connection, uuid: &str, links: &[String]) -> Result<bool, WorkspaceError> {
    let tx = immediate(conn)?;
    if !page_exists(&tx, uuid)? {
        return Ok(false);
    }
    set_links(&tx, uuid, links)?;
    tx.commit()?;
    Ok(true)
}

// Every page's links by source, each list sorted. A page without links has no entry.
pub fn load_links(conn: &Connection) -> Result<BTreeMap<String, Vec<String>>, WorkspaceError> {
    let mut stmt = conn.prepare("SELECT source_uuid, target_uuid FROM page_links ORDER BY source_uuid, target_uuid")?;
    let mut links: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?;
    for row in rows {
        let (source, target) = row?;
        links.entry(source).or_default().push(target);
    }
    Ok(links)
}

// -----------------------------------------------------------------------------------------
// Boards embedded in notes
// -----------------------------------------------------------------------------------------

// None when the board has never been saved.
pub fn load_board(conn: &Connection, uuid: &str) -> Result<Option<LoadedBoard>, WorkspaceError> {
    let board = conn
        .query_row(
            "SELECT scene, content_version, page_uuid FROM embedded_boards WHERE uuid = ?1",
            [uuid],
            |row| Ok(LoadedBoard { scene: row.get(0)?, content_version: row.get(1)?, page_uuid: row.get(2)? }),
        )
        .optional()?;
    Ok(board)
}

// Saves a board of the note `page`, creating it on its first save: a new block has no row
// until it is drawn on. Counts as a change to the note. False when the note doesn't exist,
// or when the board belongs to another page, whose board this must not take over.
pub fn save_board(conn: &Connection, page: &str, uuid: &str, board: &StoredBoard, now: i64) -> Result<bool, WorkspaceError> {
    let tx = immediate(conn)?;
    if !page_exists(&tx, page)? {
        return Ok(false);
    }
    let changed = tx.execute(
        "INSERT INTO embedded_boards (uuid, page_uuid, scene, content_version, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (uuid) DO UPDATE SET
             scene = excluded.scene, content_version = excluded.content_version, updated_at = excluded.updated_at
         WHERE embedded_boards.page_uuid = excluded.page_uuid",
        params![uuid, page, board.scene, board.content_version, now],
    )?;
    if changed > 0 {
        tx.execute("UPDATE pages SET updated_at = ?2 WHERE uuid = ?1", params![page, now])?;
        refresh_derived(&tx, page, now)?;
    }
    tx.commit()?;
    Ok(changed > 0)
}

// Deletes the boards of `page` that aren't in `keep`: those whose blocks were deleted.
pub fn delete_boards_except(conn: &Connection, page: &str, keep: &[String], now: i64) -> Result<(), WorkspaceError> {
    let keep: HashSet<&str> = keep.iter().map(String::as_str).collect();
    let tx = immediate(conn)?;
    let boards: Vec<String> = {
        let mut stmt = tx.prepare("SELECT uuid FROM embedded_boards WHERE page_uuid = ?1")?;
        let uuids = stmt.query_map([page], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?;
        uuids
    };
    let mut deleted = false;
    for board in boards.iter().filter(|board| !keep.contains(board.as_str())) {
        tx.execute("DELETE FROM embedded_boards WHERE uuid = ?1", [board])?;
        deleted = true;
    }
    if deleted {
        refresh_derived(&tx, page, now)?;
    }
    tx.commit()?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

pub mod commands {
    use super::*;
    use crate::workspace::now_ms;

    #[tauri::command]
    pub async fn load_page(app: tauri::AppHandle, uuid: String) -> Result<PageLoad, WorkspaceError> {
        with_open_workspace(app, move |w| super::load_page(&w.conn, &uuid)).await
    }

    #[tauri::command]
    pub async fn save_page_content(app: tauri::AppHandle, uuid: String, save: ContentSave) -> Result<bool, WorkspaceError> {
        with_open_workspace(app, move |w| super::save_page_content(&w.conn, &uuid, &save, now_ms())).await
    }

    #[tauri::command]
    pub async fn save_page_links(app: tauri::AppHandle, uuid: String, links: Vec<String>) -> Result<bool, WorkspaceError> {
        with_open_workspace(app, move |w| super::save_page_links(&w.conn, &uuid, &links)).await
    }

    #[tauri::command]
    pub async fn load_links(app: tauri::AppHandle) -> Result<BTreeMap<String, Vec<String>>, WorkspaceError> {
        with_open_workspace(app, |w| super::load_links(&w.conn)).await
    }

    #[tauri::command]
    pub async fn load_board(app: tauri::AppHandle, uuid: String) -> Result<Option<LoadedBoard>, WorkspaceError> {
        with_open_workspace(app, move |w| super::load_board(&w.conn, &uuid)).await
    }

    #[tauri::command]
    pub async fn save_board(
        app: tauri::AppHandle,
        page_uuid: String,
        uuid: String,
        board: StoredBoard,
    ) -> Result<bool, WorkspaceError> {
        with_open_workspace(app, move |w| super::save_board(&w.conn, &page_uuid, &uuid, &board, now_ms())).await
    }

    #[tauri::command]
    pub async fn delete_boards_except(app: tauri::AppHandle, page_uuid: String, keep: Vec<String>) -> Result<(), WorkspaceError> {
        with_open_workspace(app, move |w| super::delete_boards_except(&w.conn, &page_uuid, &keep, now_ms())).await
    }
}

#[cfg(test)]
mod tests;
