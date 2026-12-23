// The search index: the text of every page, in local_page_texts, and the full-text index
// over it, which the schema's triggers keep in step.
//
// A page's text is its title, its content and the text on the whiteboards embedded in it.
// It is worked out here (see text.rs) in the transaction of every save, so the index always
// matches the pages. Pages from before there was an index, or indexed by a version of the
// app that read text differently, are indexed when the workspace is opened.

mod text;

use crate::content::PageJson;
use crate::pages::immediate;
use crate::state::{load_local_state, save_local_state};
use crate::workspace::WorkspaceError;
use rusqlite::{params, Connection, OptionalExtension};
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

    conn.execute(
        "INSERT INTO local_page_texts (page_uuid, title, body) VALUES (?1, ?2, ?3)
         ON CONFLICT (page_uuid) DO UPDATE SET
             title = excluded.title, body = CASE WHEN ?4 THEN excluded.body ELSE body END
         WHERE title <> excluded.title OR (?4 AND body <> excluded.body)",
        params![page, title, body, json.complete],
    )?;
    Ok(())
}

// Brings only the title in the index up to date, for a change that leaves the content alone.
pub(crate) fn index_title(conn: &Connection, page: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE local_page_texts SET title = pages.title FROM pages
         WHERE pages.uuid = ?1 AND page_uuid = ?1 AND local_page_texts.title <> pages.title",
        [page],
    )?;
    Ok(())
}

// Indexes every page if the index wasn't made with this TEXT_VERSION. Returns how many
// pages it indexed.
fn index_all_if_outdated(conn: &Connection) -> Result<usize, WorkspaceError> {
    let current = json!(TEXT_VERSION);
    if load_local_state(conn, VERSION_KEY)?.as_ref() == Some(&current) {
        return Ok(0);
    }

    let tx = immediate(conn)?;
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

#[cfg(test)]
mod tests;
