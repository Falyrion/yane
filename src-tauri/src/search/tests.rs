use super::*;
use crate::content::{delete_boards_except, save_board, save_page_content, ContentSave, StoredBoard};
use crate::db;
use crate::pages::{create_page, delete_page, update_page_meta, NewBoard, NewPage, PageMetaPatch};
use serde_json::Value;

const T0: i64 = 1000;

// -----------------------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------------------

fn paragraph(text: &str) -> Value {
    json!({ "type": "paragraph", "content": [{ "type": "text", "text": text }] })
}

fn doc(blocks: Vec<Value>) -> Value {
    json!({ "type": "doc", "content": blocks })
}

fn note(uuid: &str, text: &str) -> NewPage {
    NewPage {
        uuid: uuid.into(),
        page_type: "note".into(),
        title: format!("Title {uuid}"),
        icon: None,
        banner: None,
        parent_uuid: None,
        sort_key: "a0".into(),
        content: doc(vec![paragraph(text)]).to_string(),
        content_version: 1,
        links: vec![],
        boards: vec![],
    }
}

fn add(conn: &Connection, page: NewPage) {
    create_page(conn, &page, T0).unwrap().expect("created");
}

fn save(conn: &Connection, uuid: &str, content: &str) {
    let save = ContentSave { content: content.into(), content_version: 1, links: vec![] };
    assert!(save_page_content(conn, uuid, &save, T0).unwrap());
}

fn label(text: &str) -> String {
    json!({ "shapes": [{ "type": "text", "id": "s", "x": 0, "y": 0, "text": text }] }).to_string()
}

fn draw(conn: &Connection, page: &str, board: &str, scene: &str) {
    let scene = StoredBoard { scene: scene.into(), content_version: 1 };
    assert!(save_board(conn, page, board, &scene, T0).unwrap());
}

// The pages the index finds for an FTS5 query, sorted. Also has FTS5 compare the index with
// the texts it was made from, which fails when a trigger left the two apart.
fn find(conn: &Connection, query: &str) -> Vec<String> {
    conn.execute("INSERT INTO local_page_index (local_page_index, rank) VALUES ('integrity-check', 1)", [])
        .expect("the index matches the texts");
    conn.prepare(
        "SELECT page_uuid FROM local_page_index JOIN local_page_texts ON id = local_page_index.rowid
         WHERE local_page_index MATCH ?1 ORDER BY page_uuid",
    )
    .unwrap()
    .query_map([query], |row| row.get(0))
    .unwrap()
    .map(Result::unwrap)
    .collect()
}

fn body_of(conn: &Connection, page: &str) -> String {
    conn.query_row("SELECT body FROM local_page_texts WHERE page_uuid = ?1", [page], |row| row.get(0)).unwrap()
}

// -----------------------------------------------------------------------------------------
// The text of a page
// -----------------------------------------------------------------------------------------

#[test]
fn formatting_does_not_split_words_but_blocks_do() {
    let note = doc(vec![
        json!({ "type": "heading", "attrs": { "level": 1 }, "content": [
            { "type": "text", "text": "no" },
            { "type": "text", "text": "te", "marks": [{ "type": "bold" }] },
            { "type": "text", "text": "book" },
        ] }),
        json!({ "type": "paragraph", "content": [
            { "type": "text", "text": "one" }, { "type": "hardBreak" }, { "type": "text", "text": "two" },
        ] }),
        json!({ "type": "paragraph" }),
        json!({ "type": "table", "content": [{ "type": "tableRow", "content": [
            { "type": "tableHeader", "content": [paragraph("left")] },
            { "type": "tableCell", "content": [paragraph("right")] },
        ] }] }),
        json!({ "type": "bulletList", "content": [
            { "type": "listItem", "content": [paragraph("item"), { "type": "bulletList", "content": [
                { "type": "listItem", "content": [paragraph("nested")] },
            ] }] },
        ] }),
    ]);
    assert_eq!(text::note_text(&note), "notebook\none\ntwo\nleft\nright\nitem\nnested");
}

#[test]
fn text_kept_in_attributes_counts_and_the_rest_of_them_does_not() {
    let note = doc(vec![
        json!({ "type": "paragraph", "content": [
            { "type": "text", "text": "Speed" },
            { "type": "inlineMath", "attrs": { "latex": "v = s/t" } },
            { "type": "text", "text": "goes" },
            { "type": "emoji", "attrs": { "name": "rocket" } },
            { "type": "text", "text": "up" },
            { "type": "pageReference", "attrs": { "pageId": "some-page" } },
        ] }),
        json!({ "type": "blockMath", "attrs": { "latex": "E = mc^2" } }),
        json!({ "type": "mermaidBlock", "attrs": { "code": "graph TD\n  Start --> End\n" } }),
        json!({ "type": "timelineBlock", "attrs": { "title": "Roadmap", "scale": "months", "items": [
            { "id": "i1", "title": "Beta", "start": "2026-01", "end": "2026-02", "color": "blue" },
            { "id": "i2", "title": "", "color": "pink" },
            "damaged",
        ] } }),
        json!({ "type": "pdfBlock", "attrs": { "src": "file.pdf", "name": "Invoice.pdf" } }),
        json!({ "type": "htmlBlock", "attrs": { "src": "file.html", "height": 300 } }),
        json!({ "type": "image", "attrs": { "src": "file.webp", "alt": null } }),
        json!({ "type": "whiteboardBlock", "attrs": { "src": "board" } }),
        json!({ "type": "callout", "attrs": { "emoji": "💡" }, "content": [paragraph("tip")] }),
        json!({ "type": "somethingNew", "content": [paragraph("future")] }),
    ]);
    assert_eq!(
        text::note_text(&note),
        "Speed v = s/t goes up\nE = mc^2\ngraph TD\n  Start --> End\nRoadmap\nBeta\nInvoice.pdf\ntip\nfuture"
    );
}

#[test]
fn a_board_reads_as_the_text_of_its_items() {
    let page = json!({ "version": 1, "settings": {}, "items": [
        { "id": "1", "type": "stickyNote", "fill": "#fff", "text": "Buy milk\nand bread" },
        { "id": "2", "type": "pen", "points": [1, 2, 3] },
        { "id": "3", "type": "rect", "text": "Box" },
        { "id": "4", "type": "text", "text": "" },
        { "id": "5", "type": "pageReference", "pageId": "some-page" },
    ] });
    assert_eq!(text::board_text(&page), "Buy milk\nand bread\nBox");
    assert_eq!(text::board_text(&serde_json::from_str(&label("Label")).unwrap()), "Label");
}

#[test]
fn content_of_an_unexpected_shape_has_no_text() {
    for value in [json!(null), json!([]), json!("text"), json!({}), json!({ "type": 1, "content": 2, "items": 3 })] {
        assert_eq!(text::note_text(&value), "");
        assert_eq!(text::board_text(&value), "");
    }
}

// -----------------------------------------------------------------------------------------
// Keeping the index in step
// -----------------------------------------------------------------------------------------

#[test]
fn a_new_page_is_found_by_its_title_content_and_boards() {
    let conn = db::open_in_memory();
    let boards = vec![NewBoard { uuid: "b1".into(), scene: label("diagram"), content_version: 1 }];
    add(&conn, NewPage { boards, ..note("p1", "Müller likes Cafés") });
    let scene = json!({ "version": 1, "items": [{ "type": "stickyNote", "text": "sticky" }] }).to_string();
    add(&conn, NewPage { page_type: "whiteboard".into(), content: scene, ..note("p2", "") });

    assert_eq!(find(&conn, "title"), ["p1", "p2"]);
    assert_eq!(find(&conn, "diagram"), ["p1"]);
    assert_eq!(find(&conn, "sticky"), ["p2"]);
    // Whatever the case and accents, and by the beginning of a word.
    assert_eq!(find(&conn, "MULLER cafe*"), ["p1"]);
}

#[test]
fn saving_a_page_replaces_its_text() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "before"));
    save(&conn, "p1", &doc(vec![paragraph("after")]).to_string());

    assert_eq!(find(&conn, "after"), ["p1"]);
    assert!(find(&conn, "before").is_empty());
}

#[test]
fn renaming_a_page_changes_only_its_title() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "content"));
    add(&conn, note("p2", "content"));
    let patch = PageMetaPatch { title: Some("Renamed".into()), ..Default::default() };
    update_page_meta(&conn, "p1", &patch, T0).unwrap();

    assert_eq!(find(&conn, "renamed"), ["p1"]);
    assert_eq!(find(&conn, "title"), ["p2"]);
    assert_eq!(find(&conn, "content"), ["p1", "p2"]);
}

#[test]
fn text_on_an_embedded_board_counts_for_its_note() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "words"));
    draw(&conn, "p1", "b1", &label("first"));
    draw(&conn, "p1", "b2", &label("second"));
    assert_eq!(body_of(&conn, "p1"), "words\nfirst\nsecond");

    // Saving the note keeps its boards' text; deleting a board takes its text along.
    save(&conn, "p1", &doc(vec![paragraph("other")]).to_string());
    delete_boards_except(&conn, "p1", &["b2".into()], T0).unwrap();
    assert_eq!(body_of(&conn, "p1"), "other\nsecond");
    assert!(find(&conn, "first").is_empty());
}

#[test]
fn deleting_a_page_takes_its_subtree_out_of_the_index() {
    let conn = db::open_in_memory();
    add(&conn, note("root", "word"));
    add(&conn, NewPage { parent_uuid: Some("root".into()), ..note("child", "word") });
    add(&conn, NewPage { parent_uuid: Some("child".into()), ..note("grandchild", "word") });
    add(&conn, note("other", "word"));

    delete_page(&conn, "root", T0).unwrap();
    assert_eq!(find(&conn, "word"), ["other"]);
}

#[test]
fn content_that_does_not_parse_keeps_the_text_it_had() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "words"));
    draw(&conn, "p1", "b1", &label("label"));

    draw(&conn, "p1", "b1", "{ damaged");
    assert_eq!(body_of(&conn, "p1"), "words\nlabel");
    save(&conn, "p1", "{ damaged");
    assert_eq!(body_of(&conn, "p1"), "words\nlabel");
}

#[test]
fn a_save_that_changes_no_text_does_not_write_the_index() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "words"));
    conn.execute_batch("CREATE TRIGGER no_writes BEFORE UPDATE ON local_page_texts BEGIN SELECT RAISE(ABORT, 'written'); END;")
        .unwrap();
    draw(&conn, "p1", "b1", r#"{"shapes":[{"type":"pen","id":"s","points":[1,2]}]}"#);
    save(&conn, "p1", &doc(vec![json!({ "type": "image", "attrs": { "width": 5 } }), paragraph("words")]).to_string());
}

// -----------------------------------------------------------------------------------------
// Indexing a whole workspace
// -----------------------------------------------------------------------------------------

#[test]
fn pages_from_before_the_index_are_indexed_once() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "words"));
    add(&conn, note("p2", "words"));
    conn.execute("DELETE FROM local_page_texts", []).unwrap(); // as the migration leaves it
    assert!(find(&conn, "words").is_empty());

    assert_eq!(index_all_if_outdated(&conn).unwrap(), 2);
    assert_eq!(find(&conn, "words"), ["p1", "p2"]);
    assert_eq!(index_all_if_outdated(&conn).unwrap(), 0);
}

#[test]
fn pages_indexed_by_another_version_are_indexed_again() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "words"));
    index_all_if_outdated(&conn).unwrap();
    conn.execute("UPDATE local_page_texts SET body = 'read differently'", []).unwrap();
    save_local_state(&conn, VERSION_KEY, &json!(TEXT_VERSION - 1)).unwrap();

    assert_eq!(index_all_if_outdated(&conn).unwrap(), 1);
    assert_eq!(body_of(&conn, "p1"), "words");
}

// -----------------------------------------------------------------------------------------
// Searching
// -----------------------------------------------------------------------------------------

fn found(conn: &Connection, typed: &str) -> Vec<String> {
    query::search_pages(conn, typed, 25).unwrap().into_iter().map(|hit| hit.uuid).collect()
}

#[test]
fn finds_pages_with_every_word_across_title_and_content_titles_first() {
    let conn = db::open_in_memory();
    add(&conn, NewPage { title: "Plans".into(), ..note("body", "the budget for Q3") });
    add(&conn, NewPage { title: "Budget".into(), ..note("title", "numbers of a longer text for Q3") });
    add(&conn, NewPage { title: "Budget".into(), ..note("other", "nothing else") });

    assert_eq!(found(&conn, "budg q3"), ["title", "body"]);
    assert_eq!(found(&conn, "udget"), Vec::<String>::new(), "not in the middle of a word");
    assert_eq!(query::search_pages(&conn, "budget", 1).unwrap().len(), 1);
}

#[test]
fn anything_can_be_typed() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "C++ and node.js, foo-bar AND \"quoted\""));
    for typed in ["C++", "node.js", "foo-bar", "AND", "\"quoted", "title:p1", "(foo", "foo*", "^foo", "quoted ++"] {
        assert_eq!(found(&conn, typed), ["p1"], "{typed}");
    }
    for typed in ["", " ", "\"", "*", "NEAR(", "\u{0}"] {
        assert_eq!(found(&conn, typed), Vec::<String>::new(), "{typed:?}");
    }
}

#[test]
fn a_hit_shows_what_was_found_and_where() {
    let conn = db::open_in_memory();
    let text = format!("{} the <b>budget</b> plan {}", "before ".repeat(50), "after ".repeat(50));
    add(&conn, NewPage { title: "My budget".into(), ..note("p1", &text) });

    let hit = query::search_pages(&conn, "budg", 25).unwrap().remove(0);
    let json = serde_json::to_value(&hit).unwrap();
    assert_eq!(json["title"], json!([{ "text": "My ", "hit": false }, { "text": "budget", "hit": true }]));
    let snippet: String = hit.snippet.iter().map(|part| part.text.as_str()).collect();
    assert!(snippet.starts_with('…') && snippet.ends_with('…') && snippet.contains("the <b>budget</b> plan"), "{snippet}");
    assert_eq!(hit.snippet.iter().filter(|part| part.hit).map(|part| part.text.as_str()).collect::<Vec<_>>(), ["budget"]);

    // Only the title has it: the snippet is the beginning of the content.
    add(&conn, NewPage { title: "Holiday".into(), ..note("p2", "First line") });
    let hit = query::search_pages(&conn, "holiday", 25).unwrap().remove(0);
    assert_eq!(serde_json::to_value(&hit.snippet).unwrap(), json!([{ "text": "First line", "hit": false }]));
}

// -----------------------------------------------------------------------------------------
// A damaged index
// -----------------------------------------------------------------------------------------

#[test]
fn pages_can_still_be_changed_when_the_index_is_damaged() {
    // Each makes FTS5 fail in another way.
    for damage in [
        "DELETE FROM local_page_index_data",
        "UPDATE local_page_index_data SET block = x'ffffffff'",
        "UPDATE local_page_index_data SET block = x'ffffffff' WHERE id = 1",
        "UPDATE local_page_index_data SET block = x'ffffffff' WHERE id = 10",
    ] {
        let conn = db::open_in_memory();
        for page in ["p1", "p2", "p3"] {
            add(&conn, note(page, "words"));
        }
        index_all_if_outdated(&conn).unwrap();
        conn.execute(damage, []).unwrap();

        save(&conn, "p1", &doc(vec![paragraph("changed")]).to_string());
        assert_eq!(load_local_state(&conn, VERSION_KEY).unwrap(), None, "marked to be made again: {damage}");
        let patch = PageMetaPatch { title: Some("Renamed".into()), ..Default::default() };
        assert_eq!(update_page_meta(&conn, "p1", &patch, T0).unwrap().unwrap().title, "Renamed");
        add(&conn, note("p4", "new"));
        assert_eq!(delete_page(&conn, "p2", T0).unwrap(), ["p2"]);

        let content: String =
            conn.query_row("SELECT content FROM page_contents WHERE page_uuid = 'p1'", [], |row| row.get(0)).unwrap();
        assert!(content.contains("changed"));

        // Indexing the workspace again brings everything back in step.
        assert_eq!(index_all_if_outdated(&conn).unwrap(), 3);
        assert_eq!(find(&conn, "changed renamed"), ["p1"], "{damage}");
        assert_eq!(find(&conn, "new"), ["p4"]);
        assert_eq!(find(&conn, "words"), ["p3"]);
        // With the trigger back, deleting keeps the index in step.
        delete_page(&conn, "p4", T0).unwrap();
        assert!(find(&conn, "new").is_empty());
    }
}

#[test]
fn a_failure_that_is_not_the_indexs_still_fails_the_change() {
    let conn = db::open_in_memory();
    add(&conn, note("p1", "words"));
    // No room for the database to grow, as on a full disk.
    let pages: i64 = conn.query_row("PRAGMA page_count", [], |row| row.get(0)).unwrap();
    conn.query_row(&format!("PRAGMA max_page_count = {pages}"), [], |_| Ok(())).unwrap();

    let content = doc(vec![paragraph(&"long ".repeat(20_000))]).to_string();
    let save = ContentSave { content, content_version: 1, links: vec![] };
    assert!(save_page_content(&conn, "p1", &save, T0).is_err());
    let full = change_index(&conn, || {
        conn.execute("UPDATE local_page_texts SET body = ?1", ["long ".repeat(20_000)])
    });
    assert!(full.is_err());
    assert_eq!(body_of(&conn, "p1"), "words");
}
