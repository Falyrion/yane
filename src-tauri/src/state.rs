// The workspace's favourites and settings, and the state of this device kept in the
// workspace database: the recently opened pages, how each board was last looked at, and
// other values by key (the open tabs). Device state lives in the `local_` tables, which a
// future sync must leave alone.
//
// Same rules as pages.rs: what belongs to a page goes with it (the schema's cascades), a
// write for a page that is gone reports false or is ignored, and times are set here.
// JSON values are stored as text and come back parsed; one that no longer parses reads as
// missing, so a broken value only loses itself.

use crate::pages::{check_sort_key, immediate, page_exists};
use crate::workspace::{with_open_workspace, WorkspaceError};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FavouriteRow {
    pub uuid: String,
    pub sort_key: String,
}

fn parse(text: Option<String>) -> Option<Value> {
    text.and_then(|text| serde_json::from_str(&text).ok())
}

// -----------------------------------------------------------------------------------------
// Favourites
// -----------------------------------------------------------------------------------------

// The favourite pages, ordered by their sort keys (compared as bytes, as the tree's are).
pub fn load_favourites(conn: &Connection) -> Result<Vec<FavouriteRow>, WorkspaceError> {
    let mut stmt = conn.prepare("SELECT page_uuid, sort_key FROM favourites ORDER BY sort_key, page_uuid")?;
    let rows = stmt
        .query_map([], |row| Ok(FavouriteRow { uuid: row.get(0)?, sort_key: row.get(1)? }))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// Makes a page a favourite at `sort_key`, or moves it there when it is one already. False
// when the page doesn't exist.
pub fn add_favourite(conn: &Connection, uuid: &str, sort_key: &str) -> Result<bool, WorkspaceError> {
    check_sort_key(sort_key)?;
    let tx = immediate(conn)?;
    if !page_exists(&tx, uuid)? {
        return Ok(false);
    }
    tx.execute(
        "INSERT INTO favourites (page_uuid, sort_key) VALUES (?1, ?2)
         ON CONFLICT (page_uuid) DO UPDATE SET sort_key = excluded.sort_key",
        params![uuid, sort_key],
    )?;
    tx.commit()?;
    Ok(true)
}

pub fn remove_favourite(conn: &Connection, uuid: &str) -> Result<(), WorkspaceError> {
    conn.execute("DELETE FROM favourites WHERE page_uuid = ?1", [uuid])?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Recently opened pages
// -----------------------------------------------------------------------------------------

// The most recently opened pages, most recent first, at most `limit`.
pub fn load_recents(conn: &Connection, limit: u32) -> Result<Vec<String>, WorkspaceError> {
    let mut stmt = conn.prepare("SELECT page_uuid FROM local_recents ORDER BY opened_at DESC LIMIT ?1")?;
    let rows = stmt.query_map([limit], |row| row.get(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

// Records that a page was opened, keeping only the `keep` most recent. Ignored for a page
// that doesn't exist. Each open gets a later time than every one before, even within the
// same millisecond or after the clock went back, so the order is the order of the opens.
pub fn record_open(conn: &Connection, uuid: &str, keep: u32, now: i64) -> Result<(), WorkspaceError> {
    let tx = immediate(conn)?;
    if !page_exists(&tx, uuid)? {
        return Ok(());
    }
    let latest: Option<i64> = tx.query_row("SELECT MAX(opened_at) FROM local_recents", [], |row| row.get(0))?;
    let opened_at = latest.map_or(now, |latest| now.max(latest + 1));
    tx.execute(
        "INSERT INTO local_recents (page_uuid, opened_at) VALUES (?1, ?2)
         ON CONFLICT (page_uuid) DO UPDATE SET opened_at = excluded.opened_at",
        params![uuid, opened_at],
    )?;
    tx.execute(
        "DELETE FROM local_recents WHERE page_uuid NOT IN
             (SELECT page_uuid FROM local_recents ORDER BY opened_at DESC LIMIT ?1)",
        [keep],
    )?;
    tx.commit()?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Page views and other device state
// -----------------------------------------------------------------------------------------

// How an editor was last looking at a page (a board's camera). None when not saved.
pub fn load_page_view(conn: &Connection, uuid: &str) -> Result<Option<Value>, WorkspaceError> {
    let text = conn
        .query_row("SELECT view FROM local_page_views WHERE page_uuid = ?1", [uuid], |row| row.get(0))
        .optional()?;
    Ok(parse(text))
}

// False when the page doesn't exist.
pub fn save_page_view(conn: &Connection, uuid: &str, view: &Value) -> Result<bool, WorkspaceError> {
    let tx = immediate(conn)?;
    if !page_exists(&tx, uuid)? {
        return Ok(false);
    }
    tx.execute(
        "INSERT INTO local_page_views (page_uuid, view) VALUES (?1, ?2)
         ON CONFLICT (page_uuid) DO UPDATE SET view = excluded.view",
        params![uuid, view.to_string()],
    )?;
    tx.commit()?;
    Ok(true)
}

pub fn load_local_state(conn: &Connection, key: &str) -> Result<Option<Value>, WorkspaceError> {
    let text = conn
        .query_row("SELECT value FROM local_state WHERE key = ?1", [key], |row| row.get(0))
        .optional()?;
    Ok(parse(text))
}

pub fn save_local_state(conn: &Connection, key: &str, value: &Value) -> Result<(), WorkspaceError> {
    conn.execute(
        "INSERT INTO local_state (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value.to_string()],
    )?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------------------

// Every saved setting by key. Settings never saved, or whose value no longer parses, are
// missing, so the app uses their defaults.
pub fn load_settings(conn: &Connection) -> Result<BTreeMap<String, Value>, WorkspaceError> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?;
    let mut settings = BTreeMap::new();
    for row in rows {
        let (key, text) = row?;
        if let Some(value) = parse(Some(text)) {
            settings.insert(key, value);
        }
    }
    Ok(settings)
}

// Saves the given settings, all at once, and leaves the others as they are.
pub fn save_settings(conn: &Connection, settings: &BTreeMap<String, Value>) -> Result<(), WorkspaceError> {
    let tx = immediate(conn)?;
    {
        let mut upsert = tx.prepare(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        )?;
        for (key, value) in settings {
            upsert.execute(params![key, value.to_string()])?;
        }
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
    pub async fn load_favourites(app: tauri::AppHandle) -> Result<Vec<FavouriteRow>, WorkspaceError> {
        with_open_workspace(app, |w| super::load_favourites(&w.conn)).await
    }

    #[tauri::command]
    pub async fn add_favourite(app: tauri::AppHandle, uuid: String, sort_key: String) -> Result<bool, WorkspaceError> {
        with_open_workspace(app, move |w| super::add_favourite(&w.conn, &uuid, &sort_key)).await
    }

    #[tauri::command]
    pub async fn remove_favourite(app: tauri::AppHandle, uuid: String) -> Result<(), WorkspaceError> {
        with_open_workspace(app, move |w| super::remove_favourite(&w.conn, &uuid)).await
    }

    #[tauri::command]
    pub async fn load_recents(app: tauri::AppHandle, limit: u32) -> Result<Vec<String>, WorkspaceError> {
        with_open_workspace(app, move |w| super::load_recents(&w.conn, limit)).await
    }

    #[tauri::command]
    pub async fn record_open(app: tauri::AppHandle, uuid: String, keep: u32) -> Result<(), WorkspaceError> {
        with_open_workspace(app, move |w| super::record_open(&w.conn, &uuid, keep, now_ms())).await
    }

    #[tauri::command]
    pub async fn load_page_view(app: tauri::AppHandle, uuid: String) -> Result<Option<Value>, WorkspaceError> {
        with_open_workspace(app, move |w| super::load_page_view(&w.conn, &uuid)).await
    }

    #[tauri::command]
    pub async fn save_page_view(app: tauri::AppHandle, uuid: String, view: Value) -> Result<bool, WorkspaceError> {
        with_open_workspace(app, move |w| super::save_page_view(&w.conn, &uuid, &view)).await
    }

    #[tauri::command]
    pub async fn load_local_state(app: tauri::AppHandle, key: String) -> Result<Option<Value>, WorkspaceError> {
        with_open_workspace(app, move |w| super::load_local_state(&w.conn, &key)).await
    }

    #[tauri::command]
    pub async fn save_local_state(app: tauri::AppHandle, key: String, value: Value) -> Result<(), WorkspaceError> {
        with_open_workspace(app, move |w| super::save_local_state(&w.conn, &key, &value)).await
    }

    #[tauri::command]
    pub async fn load_settings(app: tauri::AppHandle) -> Result<BTreeMap<String, Value>, WorkspaceError> {
        with_open_workspace(app, |w| super::load_settings(&w.conn)).await
    }

    #[tauri::command]
    pub async fn save_settings(app: tauri::AppHandle, settings: BTreeMap<String, Value>) -> Result<(), WorkspaceError> {
        with_open_workspace(app, move |w| super::save_settings(&w.conn, &settings)).await
    }
}

#[cfg(test)]
mod tests;
