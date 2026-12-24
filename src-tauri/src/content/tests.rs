// The same cases as the in-memory store's spec (src/features/storage/
// memoryWorkspaceStore.test.ts) for page bodies, links and embedded boards, against the
// real schema.

use super::*;
use crate::db;
use crate::pages::{create_page, delete_page, NewPage};

const T0: i64 = 1000;
const DAY: i64 = 24 * 60 * 60 * 1000;

fn add_pages(conn: &Connection, uuids: &[&str]) {
    for uuid in uuids {
        let page = NewPage {
            uuid: (*uuid).into(),
            page_type: "note".into(),
            title: (*uuid).into(),
            icon: None,
            banner: None,
            parent_uuid: None,
            sort_key: "a0".into(),
            content: "{}".into(),
            content_version: 1,
            links: vec![],
            boards: vec![],
        };
        create_page(conn, &page, T0).unwrap().expect("created");
    }
}

fn save(content: &str, links: &[&str]) -> ContentSave {
    ContentSave { content: content.into(), content_version: 1, links: links.iter().map(|s| (*s).into()).collect() }
}

const IMG: &str = "00000000-0000-4000-8000-000000000001";
const UNKNOWN: &str = "00000000-0000-4000-8000-0000000000ff";

// A body or scene that holds the given files, as an image block or item does.
fn using(files: &[&str]) -> String {
    let items: Vec<_> = files.iter().map(|f| serde_json::json!({ "type": "image", "src": format!("{f}.webp") })).collect();
    serde_json::json!({ "items": items }).to_string()
}

fn board(scene: &str) -> StoredBoard {
    StoredBoard { scene: scene.into(), content_version: 1 }
}

fn links_of(conn: &Connection) -> Vec<(String, Vec<String>)> {
    load_links(conn).unwrap().into_iter().collect()
}

fn register_image(conn: &Connection, uuid: &str) {
    conn.execute(
        "INSERT INTO media (uuid, kind, ext, size, created_at, unused_since) VALUES (?1, 'image', 'webp', 10, ?2, ?2)",
        params![uuid, T0],
    )
    .unwrap();
}

fn unused_since(conn: &Connection, media: &str) -> Option<i64> {
    conn.query_row("SELECT unused_since FROM media WHERE uuid = ?1", [media], |row| row.get(0)).unwrap()
}

// -----------------------------------------------------------------------------------------
// load_page and save_page_content
// -----------------------------------------------------------------------------------------

#[test]
fn loads_a_page_with_its_body() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    let PageLoad::Ok { page, content, content_version } = load_page(&conn, "p1").unwrap() else { panic!("missing") };
    assert_eq!((page.uuid.as_str(), content.as_str(), content_version), ("p1", "{}", 1));
}

#[test]
fn a_page_that_does_not_exist_loads_as_missing() {
    let conn = db::open_in_memory();
    assert_eq!(load_page(&conn, "gone").unwrap(), PageLoad::Missing);

    // Nor does a page whose body was taken out by hand open as an empty one.
    add_pages(&conn, &["p1"]);
    conn.execute("DELETE FROM page_contents WHERE page_uuid = 'p1'", []).unwrap();
    assert_eq!(load_page(&conn, "p1").unwrap(), PageLoad::Missing);
}

#[test]
fn a_save_replaces_the_body_and_counts_as_a_change() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    let next = ContentSave { content_version: 2, ..save(r#"{"v":2}"#, &[]) };
    assert!(save_page_content(&conn, "p1", &next, 3000).unwrap());

    let PageLoad::Ok { page, content, content_version } = load_page(&conn, "p1").unwrap() else { panic!("missing") };
    assert_eq!((content.as_str(), content_version, page.updated_at), (r#"{"v":2}"#, 2, 3000));
    assert_eq!(page.created_at, T0);
}

#[test]
fn a_save_never_brings_a_deleted_page_back() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    delete_page(&conn, "p1", T0).unwrap();

    assert!(!save_page_content(&conn, "p1", &save(r#"{"late":true}"#, &[]), T0).unwrap());
    assert_eq!(load_page(&conn, "p1").unwrap(), PageLoad::Missing);
    let rows: i64 = conn.query_row("SELECT COUNT(*) FROM page_contents", [], |row| row.get(0)).unwrap();
    assert_eq!(rows, 0);
}

#[test]
fn a_save_replaces_the_links_without_missing_targets_or_the_page_itself() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2", "p3"]);

    save_page_content(&conn, "p1", &save("{}", &["p3", "p2", "p2", "p1", "gone"]), T0).unwrap();
    assert_eq!(links_of(&conn), vec![("p1".into(), vec!["p2".into(), "p3".into()])]);

    save_page_content(&conn, "p1", &save("{}", &["p3"]), T0).unwrap();
    assert_eq!(links_of(&conn), vec![("p1".into(), vec!["p3".into()])]);

    save_page_content(&conn, "p1", &save("{}", &[]), T0).unwrap();
    assert!(links_of(&conn).is_empty());
}

#[test]
fn a_save_replaces_the_media_refs_and_their_usage() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    register_image(&conn, IMG);

    save_page_content(&conn, "p1", &save(&using(&[IMG, UNKNOWN]), &[]), T0 + DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), None);

    save_page_content(&conn, "p1", &save("{}", &[]), T0 + 2 * DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), Some(T0 + 2 * DAY));
}

#[test]
fn a_body_that_does_not_parse_keeps_the_files_it_used() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    register_image(&conn, IMG);
    save_page_content(&conn, "p1", &save(&using(&[IMG]), &[]), T0 + DAY).unwrap();

    save_page_content(&conn, "p1", &save("{ broken", &[]), T0 + 2 * DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), None);
}

#[test]
fn the_images_on_an_embedded_board_count_for_its_note() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["note"]);
    register_image(&conn, IMG);

    save_board(&conn, "note", "b1", &board(&using(&[IMG])), T0 + DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), None, "a board save adds them");
    save_page_content(&conn, "note", &save("{}", &[]), T0 + 2 * DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), None, "and a save of the note's body keeps them");

    save_board(&conn, "note", "b1", &board(&using(&[])), T0 + 3 * DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), Some(T0 + 3 * DAY));

    save_board(&conn, "note", "b1", &board(&using(&[IMG])), T0 + 4 * DAY).unwrap();
    delete_boards_except(&conn, "note", &[], T0 + 5 * DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), Some(T0 + 5 * DAY), "deleting the board drops them");
}

// -----------------------------------------------------------------------------------------
// save_page_links and load_links
// -----------------------------------------------------------------------------------------

#[test]
fn links_can_be_saved_without_the_body_and_do_not_count_as_a_change() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2"]);

    assert!(save_page_links(&conn, "p1", &["p2".into(), "gone".into(), "p1".into()]).unwrap());
    assert_eq!(links_of(&conn), vec![("p1".into(), vec!["p2".into()])]);
    let PageLoad::Ok { page, .. } = load_page(&conn, "p1").unwrap() else { panic!("missing") };
    assert_eq!(page.updated_at, T0);

    assert!(!save_page_links(&conn, "gone", &["p1".into()]).unwrap());
}

#[test]
fn links_are_listed_by_source_and_go_with_deleted_pages() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["a", "b", "c"]);
    save_page_links(&conn, "b", &["c".into(), "a".into()]).unwrap();
    save_page_links(&conn, "a", &["b".into()]).unwrap();
    assert_eq!(
        links_of(&conn),
        vec![("a".into(), vec!["b".into()]), ("b".into(), vec!["a".into(), "c".into()])]
    );

    delete_page(&conn, "a", T0).unwrap();
    assert_eq!(links_of(&conn), vec![("b".into(), vec!["c".into()])]);
}

// -----------------------------------------------------------------------------------------
// Embedded boards
// -----------------------------------------------------------------------------------------

#[test]
fn a_board_is_created_on_its_first_save_and_replaced_after() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["note"]);
    assert_eq!(load_board(&conn, "b1").unwrap(), None);

    assert!(save_board(&conn, "note", "b1", &board("1"), T0).unwrap());
    assert!(save_board(&conn, "note", "b1", &board("2"), T0).unwrap());
    assert_eq!(
        load_board(&conn, "b1").unwrap(),
        Some(LoadedBoard { scene: "2".into(), content_version: 1, page_uuid: "note".into() })
    );
}

#[test]
fn a_board_save_counts_as_a_change_to_its_note() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["note", "other"]);
    save_board(&conn, "note", "b1", &board("1"), 2000).unwrap();
    // Refused, so it changes neither note.
    save_board(&conn, "other", "b1", &board("stolen"), 3000).unwrap();

    let times = |uuid| page_row(&conn, uuid).unwrap().map(|page| (page.created_at, page.updated_at));
    assert_eq!(times("note"), Some((T0, 2000)));
    assert_eq!(times("other"), Some((T0, T0)));
    assert_eq!(times("gone"), None);
}

#[test]
fn a_board_save_refuses_a_missing_page_or_a_board_of_another_page() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["note", "other"]);
    save_board(&conn, "note", "b1", &board("1"), T0).unwrap();

    assert!(!save_board(&conn, "gone", "b2", &board("1"), T0).unwrap());
    assert!(!save_board(&conn, "other", "b1", &board("stolen"), T0).unwrap());
    assert_eq!(load_board(&conn, "b2").unwrap(), None);
    let b1 = load_board(&conn, "b1").unwrap().unwrap();
    assert_eq!((b1.scene.as_str(), b1.page_uuid.as_str()), ("1", "note"));
}

#[test]
fn deletes_only_the_boards_of_that_page_that_are_not_kept() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["note", "other"]);
    save_board(&conn, "note", "keep", &board(""), T0).unwrap();
    save_board(&conn, "note", "drop", &board(""), T0).unwrap();
    save_board(&conn, "other", "foreign", &board(""), T0).unwrap();

    delete_boards_except(&conn, "note", &["keep".into()], T0).unwrap();
    assert!(load_board(&conn, "keep").unwrap().is_some());
    assert_eq!(load_board(&conn, "drop").unwrap(), None);
    assert!(load_board(&conn, "foreign").unwrap().is_some());
}

#[test]
fn boards_go_with_their_page() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["note"]);
    save_board(&conn, "note", "b1", &board("1"), T0).unwrap();
    delete_page(&conn, "note", T0).unwrap();
    assert_eq!(load_board(&conn, "b1").unwrap(), None);
}

// -----------------------------------------------------------------------------------------
// The shape on the wire
// -----------------------------------------------------------------------------------------

#[test]
fn values_reach_the_webview_in_its_shape() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);

    let loaded = serde_json::to_value(load_page(&conn, "p1").unwrap()).unwrap();
    assert_eq!(loaded["status"], "ok");
    assert_eq!(loaded["contentVersion"], 1);
    assert_eq!(loaded["page"]["uuid"], "p1");
    assert_eq!(serde_json::to_value(PageLoad::Missing).unwrap(), serde_json::json!({ "status": "missing" }));

    save_board(&conn, "p1", "b1", &board("s"), T0).unwrap();
    assert_eq!(
        serde_json::to_value(load_board(&conn, "b1").unwrap()).unwrap(),
        serde_json::json!({ "scene": "s", "contentVersion": 1, "pageUuid": "p1" })
    );

    let save: ContentSave =
        serde_json::from_value(serde_json::json!({ "content": "{}", "contentVersion": 1, "links": [] })).unwrap();
    assert_eq!(save.content_version, 1);
}
