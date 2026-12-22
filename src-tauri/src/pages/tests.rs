// The same cases as the in-memory store's spec (src/features/storage/
// memoryWorkspaceStore.test.ts) for pages and the tree, against the real schema.

use super::*;
use crate::db;

const T0: i64 = 1000;
const DAY: i64 = 24 * 60 * 60 * 1000;

// Media files are named by uuid, as the WebView names them.
const IMG: &str = "00000000-0000-4000-8000-000000000001";
const SHARED: &str = "00000000-0000-4000-8000-000000000002";
const UNKNOWN: &str = "00000000-0000-4000-8000-0000000000ff";

fn webp(uuid: &str) -> String {
    format!("{uuid}.webp")
}

// A body that uses the given files, the way a note's image blocks do.
fn using(files: &[String]) -> String {
    let blocks: Vec<_> = files.iter().map(|f| serde_json::json!({ "type": "image", "attrs": { "src": f } })).collect();
    serde_json::json!({ "type": "doc", "content": blocks }).to_string()
}

fn new_page(uuid: &str, parent: Option<&str>) -> NewPage {
    NewPage {
        uuid: uuid.into(),
        page_type: "note".into(),
        title: uuid.into(),
        icon: None,
        banner: None,
        parent_uuid: parent.map(Into::into),
        sort_key: "a0".into(),
        content: "{}".into(),
        content_version: 1,
        links: vec![],
        boards: vec![],
    }
}

fn add_pages(conn: &Connection, pages: &[(&str, Option<&str>)]) {
    for (uuid, parent) in pages {
        create_page(conn, &new_page(uuid, *parent), T0).unwrap().expect("parent exists");
    }
}

fn uuids(conn: &Connection) -> Vec<String> {
    let mut all: Vec<String> = load_tree(conn).unwrap().into_iter().map(|row| row.uuid).collect();
    all.sort();
    all
}

fn row(conn: &Connection, uuid: &str) -> PageRow {
    load_tree(conn).unwrap().into_iter().find(|row| row.uuid == uuid).expect("page exists")
}

fn register_image(conn: &Connection, uuid: &str, now: i64) {
    conn.execute(
        "INSERT INTO media (uuid, kind, ext, size, created_at, unused_since) VALUES (?1, 'image', 'webp', 10, ?2, ?2)",
        params![uuid, now],
    )
    .unwrap();
}

fn unused_since(conn: &Connection, media: &str) -> Option<i64> {
    conn.query_row("SELECT unused_since FROM media WHERE uuid = ?1", [media], |row| row.get(0)).unwrap()
}

fn count(conn: &Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

fn patch_title(title: &str) -> PageMetaPatch {
    PageMetaPatch { title: Some(title.into()), ..Default::default() }
}

// -----------------------------------------------------------------------------------------
// create_page
// -----------------------------------------------------------------------------------------

#[test]
fn creates_a_page_with_its_metadata_content_and_times() {
    let conn = db::open_in_memory();
    let page = NewPage { icon: Some("📄".into()), content: r#"{"type":"doc"}"#.into(), ..new_page("p1", None) };

    let created = create_page(&conn, &page, T0).unwrap().unwrap();
    assert_eq!(
        created,
        PageRow {
            uuid: "p1".into(),
            page_type: "note".into(),
            title: "p1".into(),
            icon: Some("📄".into()),
            banner: None,
            parent_uuid: None,
            sort_key: "a0".into(),
            created_at: T0,
            updated_at: T0,
        }
    );
    assert_eq!(load_tree(&conn).unwrap(), vec![created]);
    let (content, version): (String, i64) = conn
        .query_row("SELECT content, content_version FROM page_contents WHERE page_uuid = 'p1'", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .unwrap();
    assert_eq!((content.as_str(), version), (r#"{"type":"doc"}"#, 1));
}

#[test]
fn create_returns_none_when_the_parent_does_not_exist() {
    let conn = db::open_in_memory();
    assert_eq!(create_page(&conn, &new_page("child", Some("gone")), T0).unwrap(), None);
    assert!(uuids(&conn).is_empty());
}

#[test]
fn create_refuses_a_uuid_that_is_taken() {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("p1", None)]);
    assert!(matches!(create_page(&conn, &new_page("p1", None), T0), Err(WorkspaceError::InvalidInput { .. })));
}

#[test]
fn create_refuses_a_banner_whose_media_is_unknown() {
    let conn = db::open_in_memory();
    for file in [webp(UNKNOWN), "not-a-file".into()] {
        let page = NewPage { banner: Some(Banner { file, offset_y: 0.0 }), ..new_page("p1", None) };
        assert!(matches!(create_page(&conn, &page, T0), Err(WorkspaceError::InvalidInput { .. })));
    }
    register_image(&conn, IMG, T0);
    let wrong_ext = NewPage { banner: Some(Banner { file: format!("{IMG}.png"), offset_y: 0.0 }), ..new_page("p1", None) };
    assert!(matches!(create_page(&conn, &wrong_ext, T0), Err(WorkspaceError::InvalidInput { .. })));
    assert!(uuids(&conn).is_empty());
}

#[test]
fn create_refuses_what_the_schema_cannot_hold() {
    let conn = db::open_in_memory();
    let wrong_type = NewPage { page_type: "folder".into(), ..new_page("p1", None) };
    assert!(matches!(create_page(&conn, &wrong_type, T0), Err(WorkspaceError::InvalidInput { .. })));
    for key in ["", "a 0", "a-0", "ä0", &"a".repeat(MAX_SORT_KEY_LEN + 1)] {
        let page = NewPage { sort_key: key.into(), ..new_page("p1", None) };
        assert!(matches!(create_page(&conn, &page, T0), Err(WorkspaceError::InvalidInput { .. })), "{key:?}");
    }
    assert!(uuids(&conn).is_empty());
}

#[test]
fn create_stores_its_links_boards_and_media_refs_with_it() {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("target", None)]);
    register_image(&conn, IMG, T0);
    register_image(&conn, SHARED, T0);
    let page = NewPage {
        links: vec!["target".into(), "gone".into(), "p1".into()],
        content: using(&[webp(IMG), webp(UNKNOWN)]),
        boards: vec![NewBoard { uuid: "b1".into(), scene: using(&[webp(SHARED)]), content_version: 1 }],
        ..new_page("p1", None)
    };
    create_page(&conn, &page, T0 + 5).unwrap().unwrap();

    let links: Vec<(String, String)> = conn
        .prepare("SELECT source_uuid, target_uuid FROM page_links")
        .unwrap()
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(links, vec![("p1".to_string(), "target".to_string())], "no missing target, no link to itself");
    assert_eq!(count(&conn, "SELECT COUNT(*) FROM embedded_boards WHERE uuid = 'b1' AND page_uuid = 'p1'"), 1);
    assert_eq!(count(&conn, "SELECT COUNT(*) FROM media_refs"), 2, "only the known files, the board's too");
    assert_eq!((unused_since(&conn, IMG), unused_since(&conn, SHARED)), (None, None), "in use");
}

#[test]
fn create_refuses_a_board_uuid_that_is_taken() {
    let conn = db::open_in_memory();
    let board = || NewBoard { uuid: "b1".into(), scene: "{}".into(), content_version: 1 };
    create_page(&conn, &NewPage { boards: vec![board()], ..new_page("p1", None) }, T0).unwrap();
    let second = NewPage { boards: vec![board()], ..new_page("p2", None) };
    assert!(matches!(create_page(&conn, &second, T0), Err(WorkspaceError::InvalidInput { .. })));
    assert_eq!(uuids(&conn), vec!["p1"]);
}

// -----------------------------------------------------------------------------------------
// update_page_meta
// -----------------------------------------------------------------------------------------

#[test]
fn update_changes_only_the_fields_given_and_counts_as_a_change() {
    let conn = db::open_in_memory();
    create_page(&conn, &NewPage { icon: Some("📄".into()), ..new_page("p1", None) }, T0).unwrap();

    let renamed = update_page_meta(&conn, "p1", &patch_title("Renamed"), 2000).unwrap().unwrap();
    assert_eq!(
        (renamed.title.as_str(), renamed.icon.as_deref(), renamed.updated_at, renamed.created_at),
        ("Renamed", Some("📄"), 2000, T0)
    );

    let cleared = update_page_meta(&conn, "p1", &PageMetaPatch { icon: Some(None), ..Default::default() }, 3000)
        .unwrap()
        .unwrap();
    assert_eq!((cleared.title.as_str(), cleared.icon), ("Renamed", None));
}

#[test]
fn update_returns_none_for_a_page_that_does_not_exist() {
    let conn = db::open_in_memory();
    assert_eq!(update_page_meta(&conn, "gone", &patch_title("x"), T0).unwrap(), None);
}

#[test]
fn update_refuses_a_banner_whose_media_is_unknown() {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("p1", None)]);
    let patch = PageMetaPatch { banner: Some(Some(Banner { file: webp(UNKNOWN), offset_y: 0.0 })), ..Default::default() };
    assert!(matches!(update_page_meta(&conn, "p1", &patch, T0), Err(WorkspaceError::InvalidInput { .. })));
}

#[test]
fn a_banner_counts_as_a_use_while_it_is_set() {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("p1", None)]);
    register_image(&conn, IMG, T0);

    let banner = Banner { file: webp(IMG), offset_y: 30.0 };
    let set = PageMetaPatch { banner: Some(Some(banner.clone())), ..Default::default() };
    assert_eq!(update_page_meta(&conn, "p1", &set, 2000).unwrap().unwrap().banner, Some(banner));
    assert_eq!(unused_since(&conn, IMG), None);
    assert_eq!(row(&conn, "p1").banner.map(|b| b.file), Some(webp(IMG)), "read back by file name");

    let clear = PageMetaPatch { banner: Some(None), ..Default::default() };
    update_page_meta(&conn, "p1", &clear, 3000).unwrap();
    assert_eq!(unused_since(&conn, IMG), Some(3000), "the grace period starts");
}

#[test]
fn a_banner_that_the_body_uses_too_stays_in_use_when_removed() {
    let conn = db::open_in_memory();
    register_image(&conn, IMG, T0);
    create_page(&conn, &NewPage { content: using(&[webp(IMG)]), ..new_page("p1", None) }, T0).unwrap();
    let set = PageMetaPatch { banner: Some(Some(Banner { file: webp(IMG), offset_y: 0.0 })), ..Default::default() };
    update_page_meta(&conn, "p1", &set, 2000).unwrap();
    let clear = PageMetaPatch { banner: Some(None), ..Default::default() };
    update_page_meta(&conn, "p1", &clear, 3000).unwrap();
    assert_eq!(unused_since(&conn, IMG), None);
}

#[test]
fn the_metadata_patch_tells_null_from_left_out() {
    let patch: PageMetaPatch = serde_json::from_str(r#"{"icon":null}"#).unwrap();
    assert_eq!((patch.title, patch.icon, patch.banner), (None, Some(None), None));
    let patch: PageMetaPatch = serde_json::from_str(r#"{"title":"x","icon":"🙂"}"#).unwrap();
    assert_eq!((patch.title.as_deref(), patch.icon), (Some("x"), Some(Some("🙂".to_string()))));
}

// -----------------------------------------------------------------------------------------
// move_page
// -----------------------------------------------------------------------------------------

fn moving_tree() -> Connection {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("a", None), ("b", None), ("a1", Some("a")), ("a11", Some("a1"))]);
    conn
}

#[test]
fn moves_a_page_under_another_one_keeping_its_update_time() {
    let conn = moving_tree();
    assert!(move_page(&conn, "b", Some("a1"), "b0").unwrap());
    let b = row(&conn, "b");
    assert_eq!((b.parent_uuid.as_deref(), b.sort_key.as_str(), b.updated_at), (Some("a1"), "b0", T0));
}

#[test]
fn moves_a_page_to_the_tree_root() {
    let conn = moving_tree();
    assert!(move_page(&conn, "a11", None, "z0").unwrap());
    assert_eq!(row(&conn, "a11").parent_uuid, None);
}

#[test]
fn refuses_to_move_a_page_into_itself_or_below_itself() {
    let conn = moving_tree();
    assert!(!move_page(&conn, "a", Some("a"), "a0").unwrap());
    assert!(!move_page(&conn, "a", Some("a11"), "a0").unwrap());
    assert_eq!(row(&conn, "a").parent_uuid, None);
}

#[test]
fn refuses_a_page_or_a_parent_that_does_not_exist() {
    let conn = moving_tree();
    assert!(!move_page(&conn, "gone", None, "a0").unwrap());
    assert!(!move_page(&conn, "a", Some("gone"), "a0").unwrap());
}

#[test]
fn move_refuses_a_malformed_sort_key() {
    let conn = moving_tree();
    assert!(matches!(move_page(&conn, "b", None, "a 0"), Err(WorkspaceError::InvalidInput { .. })));
    assert_eq!(row(&conn, "b").sort_key, "a0");
}

// -----------------------------------------------------------------------------------------
// delete_page
// -----------------------------------------------------------------------------------------

#[test]
fn deletes_the_page_and_its_whole_subtree_and_returns_their_uuids() {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("a", None), ("a1", Some("a")), ("a11", Some("a1")), ("a2", Some("a")), ("b", None)]);
    let mut deleted = delete_page(&conn, "a", T0).unwrap();
    deleted.sort();
    assert_eq!(deleted, vec!["a", "a1", "a11", "a2"]);
    assert_eq!(uuids(&conn), vec!["b"]);
}

#[test]
fn delete_returns_an_empty_list_for_a_page_that_does_not_exist() {
    let conn = db::open_in_memory();
    assert!(delete_page(&conn, "gone", T0).unwrap().is_empty());
}

#[test]
fn deletes_everything_that_belongs_to_the_deleted_pages() {
    let conn = db::open_in_memory();
    add_pages(&conn, &[("a", None), ("b", None)]);
    let a1 = NewPage {
        links: vec!["b".into()],
        boards: vec![NewBoard { uuid: "board".into(), scene: "{}".into(), content_version: 1 }],
        ..new_page("a1", Some("a"))
    };
    create_page(&conn, &a1, T0).unwrap();
    create_page(&conn, &NewPage { links: vec!["a1".into()], ..new_page("c", None) }, T0).unwrap();
    conn.execute_batch(
        "INSERT INTO favourites (page_uuid, sort_key) VALUES ('a1', 'a0');
         INSERT INTO local_recents (page_uuid, opened_at) VALUES ('a1', 1);
         INSERT INTO local_page_views (page_uuid, view) VALUES ('a1', '{}');",
    )
    .unwrap();

    delete_page(&conn, "a", T0).unwrap();

    for table in ["page_contents", "embedded_boards", "page_links", "favourites", "local_recents", "local_page_views"] {
        let left = count(&conn, &format!("SELECT COUNT(*) FROM {table} WHERE {}", match table {
            "page_links" => "source_uuid = 'a1' OR target_uuid = 'a1'",
            "page_contents" => "page_uuid IN ('a', 'a1')",
            _ => "page_uuid = 'a1'",
        }));
        assert_eq!(left, 0, "{table}");
    }
}

#[test]
fn deleting_the_page_that_used_a_file_starts_its_grace_period() {
    let conn = db::open_in_memory();
    register_image(&conn, IMG, T0);
    register_image(&conn, SHARED, T0);
    add_pages(&conn, &[("a", None)]);
    let child = NewPage { content: using(&[webp(IMG), webp(SHARED)]), ..new_page("a1", Some("a")) };
    create_page(&conn, &child, T0).unwrap();
    create_page(&conn, &NewPage { content: using(&[webp(SHARED)]), ..new_page("b", None) }, T0).unwrap();

    delete_page(&conn, "a", T0 + DAY).unwrap();
    assert_eq!(unused_since(&conn, IMG), Some(T0 + DAY));
    assert_eq!(unused_since(&conn, SHARED), None, "b still uses it");
}

// -----------------------------------------------------------------------------------------
// What crosses to the WebView
// -----------------------------------------------------------------------------------------

#[test]
fn rows_reach_the_webview_in_its_shape() {
    let conn = db::open_in_memory();
    let created = create_page(&conn, &new_page("p1", None), T0).unwrap().unwrap();
    assert_eq!(
        serde_json::to_value(created).unwrap(),
        serde_json::json!({
            "uuid": "p1", "type": "note", "title": "p1", "icon": null, "banner": null,
            "parentUuid": null, "sortKey": "a0", "createdAt": T0, "updatedAt": T0,
        })
    );

    let page: NewPage = serde_json::from_value(serde_json::json!({
        "uuid": "p2", "type": "whiteboard", "title": "Board", "parentUuid": "p1", "sortKey": "a1",
        "content": "{}", "contentVersion": 1, "links": [],
    }))
    .unwrap();
    assert_eq!((page.icon, page.banner, page.boards.len()), (None, None, 0), "optional fields may be left out");
}
