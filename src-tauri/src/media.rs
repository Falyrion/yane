// Media files: images, PDFs and the files of HTML blocks, each kind in its own folder,
// <root>/media/<folder>/<uuid>.<ext>. The WebView writes a file there and then registers
// it here; pages refer to it by its file name, `<uuid>.<ext>`.
//
// Which pages use which file (media_refs) is worked out here, never sent by the WebView:
// a page uses every registered file whose name is a string somewhere in its body or in one
// of its embedded boards, and its banner. That reads the JSON without knowing its format,
// so a new kind of block that holds a file needs no change here, and an image drawn into
// an embedded board counts for its note however the two are saved.
//
// A file no page uses is deleted only after a grace period, so undo can still bring it back:
// delete an image, the save drops its ref, undo puts it back, the next save adds the ref
// again. The collection runs when a workspace is opened and when it is closed. It also
// deletes files in media/ that have no row (left by a crash between writing and
// registering, or copied in by hand) once they are as old as the grace period.

use crate::pages::{immediate, invalid};
use crate::workspace::WorkspaceError;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const MEDIA_DIR: &str = "media";

// How long a file nothing uses is kept before it is deleted.
pub const GRACE_MS: i64 = 24 * 60 * 60 * 1000;

// The kinds of media file and their folders in media/, as the schema's CHECK on media.kind
// and the WebView (src/features/media) have them.
const KINDS: [(&str, &str); 3] = [("image", "images"), ("pdf", "pdf"), ("html", "html")];

// Longest extension a media file can have.
const MAX_EXT_LEN: usize = 8;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewMedia {
    pub uuid: String,
    pub kind: String,
    pub ext: String,
}

// What a collection deleted, by file name.
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Collected {
    // Files that were registered and unused for the grace period.
    pub unused: Vec<String>,
    // Files in media/ that had no row.
    pub unregistered: Vec<String>,
}

pub fn kind_folder(kind: &str) -> Option<&'static str> {
    KINDS.iter().find(|(k, _)| *k == kind).map(|(_, folder)| *folder)
}

fn is_uuid(text: &str) -> bool {
    text.len() == 36
        && text.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit() && !b.is_ascii_uppercase(),
        })
}

fn is_ext(text: &str) -> bool {
    !text.is_empty() && text.len() <= MAX_EXT_LEN && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

// The uuid and extension of a media file name, `<uuid>.<ext>`. None for anything else.
pub fn split_file_name(name: &str) -> Option<(&str, &str)> {
    let (uuid, ext) = name.split_once('.')?;
    (is_uuid(uuid) && is_ext(ext)).then_some((uuid, ext))
}

// -----------------------------------------------------------------------------------------
// Registering
// -----------------------------------------------------------------------------------------

// Starts tracking a file just written to media/ in `root`, taking its size from the file.
// It counts as unused until a page uses it. A uuid that is tracked already is left as it
// is, so a file copied in again (from a template, say) is stored once. Refuses a file that
// isn't there.
pub fn register_media(conn: &Connection, root: &Path, media: &NewMedia, now: i64) -> Result<(), WorkspaceError> {
    if !is_uuid(&media.uuid) {
        return Err(invalid(format!("not a media uuid: {:?}", media.uuid)));
    }
    let Some(folder) = kind_folder(&media.kind) else {
        return Err(invalid(format!("not a media kind: {:?}", media.kind)));
    };
    if !is_ext(&media.ext) {
        return Err(invalid(format!("not a media file extension: {:?}", media.ext)));
    }
    let name = format!("{}.{}", media.uuid, media.ext);
    let size = match std::fs::metadata(media_path(root, folder, &name)) {
        Ok(meta) if meta.is_file() => meta.len() as i64,
        _ => return Err(invalid(format!("media file {folder}/{name} isn't there"))),
    };
    conn.execute(
        "INSERT OR IGNORE INTO media (uuid, kind, ext, size, created_at, unused_since) VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![media.uuid, media.kind, media.ext, size, now],
    )?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Refs
// -----------------------------------------------------------------------------------------

// Adds every string in `json` that is a media file name to `names`. False when `json`
// doesn't parse, when the names it holds can't be known.
fn collect_names(json: &str, names: &mut BTreeSet<String>) -> bool {
    fn walk(value: &Value, names: &mut BTreeSet<String>) {
        match value {
            Value::String(text) => {
                if split_file_name(text).is_some() {
                    names.insert(text.clone());
                }
            }
            Value::Array(items) => items.iter().for_each(|item| walk(item, names)),
            Value::Object(fields) => fields.values().for_each(|field| walk(field, names)),
            _ => {}
        }
    }
    match serde_json::from_str::<Value>(json) {
        Ok(value) => {
            walk(&value, names);
            true
        }
        Err(_) => false,
    }
}

fn media_refs_of(conn: &Connection, page: &str) -> rusqlite::Result<BTreeSet<String>> {
    let mut stmt = conn.prepare("SELECT media_uuid FROM media_refs WHERE page_uuid = ?1")?;
    let refs = stmt.query_map([page], |row| row.get(0))?.collect();
    refs
}

// Works out which files `page` uses from its body, its embedded boards and its banner, and
// updates the usage of every file that gained or lost the page. When the body or a board
// doesn't parse, the page keeps the files it had and only gains new ones: a body that
// can't be read must never read as using nothing.
pub(crate) fn refresh_page_media(conn: &Connection, page: &str, now: i64) -> rusqlite::Result<()> {
    let previous = media_refs_of(conn, page)?;

    let mut names = BTreeSet::new();
    let mut complete = true;
    {
        let mut stmt = conn.prepare(
            "SELECT content FROM page_contents WHERE page_uuid = ?1
             UNION ALL
             SELECT scene FROM embedded_boards WHERE page_uuid = ?1",
        )?;
        let mut rows = stmt.query([page])?;
        while let Some(row) = rows.next()? {
            complete &= collect_names(&row.get::<_, String>(0)?, &mut names);
        }
    }

    if complete {
        conn.execute("DELETE FROM media_refs WHERE page_uuid = ?1", [page])?;
    }
    let mut insert = conn.prepare(
        "INSERT OR IGNORE INTO media_refs (media_uuid, page_uuid)
         SELECT uuid, ?3 FROM media WHERE uuid = ?1 AND ext = ?2",
    )?;
    for name in &names {
        if let Some((uuid, ext)) = split_file_name(name) {
            insert.execute(params![uuid, ext, page])?;
        }
    }
    conn.execute(
        "INSERT OR IGNORE INTO media_refs (media_uuid, page_uuid)
         SELECT banner_media, uuid FROM pages WHERE uuid = ?1 AND banner_media IS NOT NULL",
        [page],
    )?;

    let next = media_refs_of(conn, page)?;
    refresh_usage(conn, previous.union(&next), now)
}

// A file in use has no unused_since. One that just lost its last ref gets the time now;
// one that was already unused keeps its time, so its grace period isn't restarted.
pub(crate) fn refresh_usage<'a>(
    conn: &Connection,
    media: impl IntoIterator<Item = &'a String>,
    now: i64,
) -> rusqlite::Result<()> {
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
// Collecting
// -----------------------------------------------------------------------------------------

pub(crate) fn media_path(root: &Path, folder: &str, name: &str) -> PathBuf {
    root.join(MEDIA_DIR).join(folder).join(name)
}

// Deletes what nothing has used for `grace_ms`: the rows first, in one transaction, then
// their files. A file that can't be deleted is left without a row, for a later collection
// to find among the unregistered ones. Never the other way round, which could leave a row
// for a file that is gone.
pub fn collect_unused_media(conn: &Connection, root: &Path, grace_ms: i64, now: i64) -> Result<Collected, WorkspaceError> {
    let cutoff = now - grace_ms;
    let mut collected = Collected::default();

    let unused: Vec<(String, String, String)> = {
        let tx = immediate(conn)?;
        let rows = {
            let mut stmt = tx.prepare(
                "SELECT uuid, kind, ext FROM media
                 WHERE unused_since IS NOT NULL AND unused_since <= ?1
                   AND NOT EXISTS (SELECT 1 FROM media_refs WHERE media_uuid = media.uuid)",
            )?;
            let rows = stmt
                .query_map([cutoff], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            rows
        };
        let mut delete = tx.prepare("DELETE FROM media WHERE uuid = ?1")?;
        for (uuid, _, _) in &rows {
            delete.execute([uuid])?;
        }
        drop(delete);
        tx.commit()?;
        rows
    };

    for (uuid, kind, ext) in unused {
        let name = format!("{uuid}.{ext}");
        if let Some(folder) = kind_folder(&kind) {
            remove_logged(&media_path(root, folder, &name));
        }
        collected.unused.push(name);
    }

    let known: HashSet<String> = {
        let mut stmt = conn.prepare("SELECT uuid || '.' || ext FROM media")?;
        let names = stmt.query_map([], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?;
        names
    };
    for (_, folder) in KINDS {
        let Ok(entries) = std::fs::read_dir(root.join(MEDIA_DIR).join(folder)) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() || known.contains(&name) {
                continue;
            }
            let modified = meta
                .modified()
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|age| age.as_millis() as i64);
            // A file whose time can't be read is kept: it may be one being written now.
            if modified.is_some_and(|modified| modified <= cutoff) {
                remove_logged(&entry.path());
                collected.unregistered.push(name);
            }
        }
    }

    collected.unused.sort();
    collected.unregistered.sort();
    Ok(collected)
}

fn remove_logged(path: &Path) {
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
        Err(err) => log::warn!("couldn't delete the unused media file {}: {err}", path.display()),
    }
}

// Runs a collection with the usual grace period. It only tidies up, so a failure is
// logged and never keeps a workspace from opening or closing.
pub fn collect_logged(conn: &Connection, root: &Path, now: i64) {
    match collect_unused_media(conn, root, GRACE_MS, now) {
        Ok(collected) => {
            let count = collected.unused.len() + collected.unregistered.len();
            if count > 0 {
                log::info!("deleted {count} unused media files in {}", root.display());
            }
        }
        Err(err) => log::warn!("couldn't collect the unused media of {}: {err:?}", root.display()),
    }
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

pub mod commands {
    use super::*;
    use crate::workspace::{now_ms, with_open_workspace};

    #[tauri::command]
    pub async fn register_media(app: tauri::AppHandle, media: NewMedia) -> Result<(), WorkspaceError> {
        with_open_workspace(app, move |w| super::register_media(&w.conn, &w.root, &media, now_ms())).await
    }
}

#[cfg(test)]
mod tests;
