// The search index: the text of every page, in local_page_texts, and the full-text index
// over it, which the schema's triggers keep in step.
//
// A page's text is its title, its content and the text on the whiteboards embedded in it.
// It is worked out here (see text.rs) in the transaction of every save, so the index always
// matches the pages. Pages from before there was an index, or indexed by a version of the
// app that read text differently, are indexed when the workspace is opened.
//
// The index can be damaged like any other part of the database, but nothing is lost with it.
// So a change to a page never fails because of the index: the index is then left as it is,
// and made again when the workspace is next opened (see also repair_search in db/mod.rs).

mod query;
mod text;

use crate::content::PageJson;
use crate::pages::immediate;
use crate::state::{load_local_state, save_local_state};
use crate::workspace::WorkspaceError;
use rusqlite::{params, Connection, ErrorCode, OptionalExtension};
use serde_json::json;

// The version of what text.rs reads as a page's text. Raising it has every workspace index
// its pages again when it is next opened.
const TEXT_VERSION: i64 = 1;

// Where local_state keeps the TEXT_VERSION the index was made with.
const VERSION_KEY: &str = "searchTextVersion";

// Brings the index up to date with a page's title and content. When the body or a board
// didn't parse, the page keeps the text it was last indexed with. A page whose text is
// still the same isn't written: drawing on a board saves often without changing any text.
pub(crate) fn index_page(conn: &Connection, page: &str, json: &PageJson) -> rusqlite::Result<()> {
    let found: Option<(String, String)> = conn
        .query_row("SELECT type, title FROM pages WHERE uuid = ?1", [page], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?;
    let Some((page_type, title)) = found else { return Ok(()) };

    let read_body = if page_type == "whiteboard" { text::board_text } else { text::note_text };
    let texts: Vec<String> = json.body.iter().map(read_body).chain(json.boards.iter().map(text::board_text)).collect();
    let body = texts.into_iter().filter(|text| !text.is_empty()).collect::<Vec<_>>().join("\n");

    change_index(conn, || {
        conn.execute(
            "INSERT INTO local_page_texts (page_uuid, title, body) VALUES (?1, ?2, ?3)
             ON CONFLICT (page_uuid) DO UPDATE SET
                 title = excluded.title, body = CASE WHEN ?4 THEN excluded.body ELSE body END
             WHERE title <> excluded.title OR (?4 AND body <> excluded.body)",
            params![page, title, body, json.complete],
        )
    })?;
    Ok(())
}

// Brings only the title in the index up to date, for a change that leaves the content alone.
pub(crate) fn index_title(conn: &Connection, page: &str) -> rusqlite::Result<()> {
    change_index(conn, || {
        conn.execute(
            "UPDATE local_page_texts SET title = pages.title FROM pages
             WHERE pages.uuid = ?1 AND page_uuid = ?1 AND local_page_texts.title <> pages.title",
            [page],
        )
    })?;
    Ok(())
}

// Takes pages that are about to be deleted out of the index. The cascade would do that too,
// but it would fail along with a damaged index, and the pages couldn't be deleted.
pub(crate) fn unindex_pages(conn: &Connection, pages: &[String]) -> rusqlite::Result<()> {
    let delete = || {
        let mut stmt = conn.prepare("DELETE FROM local_page_texts WHERE page_uuid = ?1")?;
        pages.iter().try_fold(0, |count, page| Ok(count + stmt.execute([page])?))
    };
    if change_index(conn, delete)? {
        return Ok(());
    }

    // Without the trigger, only the texts go and the index isn't touched.
    let trigger: String = conn.query_row(
        "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'local_page_texts_deleted'",
        [],
        |row| row.get(0),
    )?;
    conn.execute_batch("DROP TRIGGER local_page_texts_deleted")?;
    delete()?;
    conn.execute_batch(&trigger)
}

// Whether a change to the index failed because of what is in the index. FTS5 doesn't always
// recognise damage as such: it may also try to write a row that is there already, or refuse
// the index's settings with a plain error. Anything else (a full disk, say) isn't the
// index's fault, and may have ended the whole transaction.
fn is_index_damage(err: &rusqlite::Error) -> bool {
    matches!(
        err.sqlite_error_code(),
        Some(ErrorCode::DatabaseCorrupt | ErrorCode::ConstraintViolation | ErrorCode::Unknown)
    )
}

// Runs a change to local_page_texts, which returns how many rows it changed, inside the
// transaction of the change it follows from. When the index turns out to be damaged, only
// this change is undone and the index is marked to be made again: false then.
fn change_index(conn: &Connection, change: impl FnOnce() -> rusqlite::Result<usize>) -> rusqlite::Result<bool> {
    conn.execute_batch("SAVEPOINT search_index")?;
    let result = change().and_then(|changed| {
        // FTS5 may leave writing the index to the commit, where damage would fail the whole
        // transaction. This has it write now.
        if changed > 0 {
            conn.execute("INSERT INTO local_page_index (local_page_index) VALUES ('flush')", [])?;
        }
        Ok(())
    });
    match result {
        Ok(()) => {
            conn.execute_batch("RELEASE search_index")?;
            Ok(true)
        }
        Err(err) if is_index_damage(&err) => {
            log::warn!("the search index is damaged, it will be made again when the workspace is next opened: {err}");
            conn.execute_batch("ROLLBACK TO search_index; RELEASE search_index")?;
            conn.execute("DELETE FROM local_state WHERE key = ?1", [VERSION_KEY])?;
            Ok(false)
        }
        // The caller's transaction fails, which undoes the savepoint too.
        Err(err) => Err(err),
    }
}

// Indexes every page if the index wasn't made with this TEXT_VERSION, or if a page is missing
// from it (its tables are new). Returns how many pages it indexed.
fn index_all_if_outdated(conn: &Connection) -> Result<usize, WorkspaceError> {
    let current = json!(TEXT_VERSION);
    let missing: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM pages WHERE uuid NOT IN (SELECT page_uuid FROM local_page_texts))",
        [],
        |row| row.get(0),
    )?;
    if !missing && load_local_state(conn, VERSION_KEY)?.as_ref() == Some(&current) {
        return Ok(0);
    }

    let tx = immediate(conn)?;
    // First from the texts as they are: changing them takes the old text out of the index,
    // which has to be there.
    tx.execute("INSERT INTO local_page_index (local_page_index) VALUES ('rebuild')", [])?;
    let pages: Vec<String> = {
        let mut stmt = tx.prepare("SELECT uuid FROM pages")?;
        let uuids = stmt.query_map([], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?;
        uuids
    };
    for page in &pages {
        index_page(&tx, page, &PageJson::read(&tx, page)?)?;
    }
    save_local_state(&tx, VERSION_KEY, &current)?;
    tx.commit()?;
    Ok(pages.len())
}

// index_all_if_outdated for opening a workspace, which must work without a search index too.
// The version is only written once every page is indexed, so the next open tries again.
pub fn index_all_logged(conn: &Connection) {
    match index_all_if_outdated(conn) {
        Ok(0) => {}
        Ok(count) => log::info!("indexed {count} pages for search"),
        Err(err) => log::warn!("couldn't index the workspace for search: {err:?}"),
    }
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

pub mod commands {
    use super::query::{self, SearchHit};
    use crate::workspace::{with_open_workspace, WorkspaceError};

    #[tauri::command]
    pub async fn search_pages(app: tauri::AppHandle, query: String, limit: u32) -> Result<Vec<SearchHit>, WorkspaceError> {
        with_open_workspace(app, move |w| query::search_pages(&w.conn, &query, limit)).await
    }
}

#[cfg(test)]
mod tests;
