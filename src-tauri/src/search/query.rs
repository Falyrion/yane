// Searching: what someone typed as an FTS5 query, and the pages it finds.

use crate::workspace::WorkspaceError;
use rusqlite::{params, Connection};
use serde::Serialize;

// The most results a search returns, whatever it asks for.
const MAX_LIMIT: u32 = 100;

// About how many words of a page's content a result shows.
const SNIPPET_WORDS: u32 = 16;

// What highlight() and snippet() put around the words found, to tell them apart in what
// they return. Control characters, as no one types them.
const HIT_START: char = '\u{2}';
const HIT_END: char = '\u{3}';

// A piece of a result's text: a word that was found, or what is around it. The WebView gets
// pieces rather than markup, so a page's text is never read as HTML.
#[derive(Debug, PartialEq, Serialize)]
pub struct TextPart {
    pub text: String,
    pub hit: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct SearchHit {
    pub uuid: String,
    // The page's whole title.
    pub title: Vec<TextPart>,
    // The part of its content with the most hits, or its beginning when only the title has any.
    pub snippet: Vec<TextPart>,
}

// Turns what was typed into an FTS5 query for the pages that have every word, or words that
// start with it. Each word is quoted, as FTS5 has a syntax of its own: "C++", "foo-bar" or a
// single quote would be errors. A word without a letter or digit is left out, as the index
// has none like it. None when no word is left.
fn fts_query(typed: &str) -> Option<String> {
    let words: Vec<String> = typed
        .split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|word| word.chars().any(char::is_alphanumeric))
        .map(|word| format!("\"{}\"*", word.replace('"', "\"\"")))
        .collect();
    (!words.is_empty()).then(|| words.join(" "))
}

// Splits what highlight() or snippet() returned at its markers, on one line.
fn parts(marked: &str) -> Vec<TextPart> {
    let mut parts = Vec::new();
    let mut hit = false;
    for piece in marked.split_inclusive([HIT_START, HIT_END]) {
        let text = piece.trim_end_matches([HIT_START, HIT_END]).replace(char::is_whitespace, " ");
        if !text.is_empty() {
            parts.push(TextPart { text, hit });
        }
        hit = piece.ends_with(HIT_START);
    }
    parts
}

// The pages that match what was typed, best first, at most `limit`. A word counts more in a
// page's title than in its content. Nothing typed finds nothing.
pub fn search_pages(conn: &Connection, typed: &str, limit: u32) -> Result<Vec<SearchHit>, WorkspaceError> {
    let Some(query) = fts_query(typed) else { return Ok(Vec::new()) };
    let mut stmt = conn.prepare_cached(
        "SELECT page_uuid,
                highlight(local_page_index, 0, ?3, ?4),
                snippet(local_page_index, 1, ?3, ?4, '…', ?5)
         FROM local_page_index JOIN local_page_texts ON local_page_texts.id = local_page_index.rowid
         WHERE local_page_index MATCH ?1 AND rank MATCH 'bm25(10.0, 1.0)'
         ORDER BY rank LIMIT ?2",
    )?;
    let hits = stmt
        .query_map(
            params![query, limit.min(MAX_LIMIT), HIT_START.to_string(), HIT_END.to_string(), SNIPPET_WORDS],
            |row| {
                Ok(SearchHit {
                    uuid: row.get(0)?,
                    title: parts(&row.get::<_, String>(1)?),
                    snippet: parts(&row.get::<_, String>(2)?),
                })
            },
        )?
        .collect::<rusqlite::Result<_>>()?;
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_word_is_quoted_and_matches_by_its_beginning() {
        assert_eq!(fts_query("  budget q3 "), Some(r#""budget"* "q3"*"#.into()));
        assert_eq!(fts_query(r#"C++ -- "say OR"#), Some(r#""C++"* """say"* "OR"*"#.into()));
        assert_eq!(fts_query("日本\u{0}語"), Some(r#""日本"* "語"*"#.into()));
        for nothing in ["", "  ", "++ \" * ()", "\u{0}"] {
            assert_eq!(fts_query(nothing), None, "{nothing:?}");
        }
    }

    #[test]
    fn marked_text_splits_into_hits_and_the_rest() {
        let part = |text: &str, hit| TextPart { text: text.into(), hit };
        assert_eq!(
            parts("a\n\u{2}bud\u{3}get \u{2}b\u{3}"),
            [part("a ", false), part("bud", true), part("get ", false), part("b", true)]
        );
        assert_eq!(parts("plain"), [part("plain", false)]);
        assert_eq!(parts(""), []);
    }
}
