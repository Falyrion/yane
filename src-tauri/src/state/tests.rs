// The same cases as the in-memory store's spec (src/features/storage/
// memoryWorkspaceStore.test.ts) for favourites, device state and settings, against the
// real schema.

use super::*;
use crate::db;
use crate::pages::{create_page, delete_page, NewPage};
use serde_json::json;

const T0: i64 = 1000;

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
            media: vec![],
            boards: vec![],
        };
        create_page(conn, &page, T0).unwrap().expect("created");
    }
}

fn favourites(conn: &Connection) -> Vec<String> {
    load_favourites(conn).unwrap().into_iter().map(|row| row.uuid).collect()
}

// -----------------------------------------------------------------------------------------
// Favourites
// -----------------------------------------------------------------------------------------

#[test]
fn lists_favourites_by_their_sort_keys_compared_as_bytes() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2", "p3"]);
    assert!(add_favourite(&conn, "p1", "a1").unwrap());
    assert!(add_favourite(&conn, "p2", "Z").unwrap()); // before 'a' as bytes, after it by locale
    assert!(add_favourite(&conn, "p3", "a0V").unwrap());
    assert_eq!(favourites(&conn), ["p2", "p3", "p1"]);
    assert_eq!(load_favourites(&conn).unwrap()[0], FavouriteRow { uuid: "p2".into(), sort_key: "Z".into() });
}

#[test]
fn moves_a_favourite_that_is_added_again_and_removes_one() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2"]);
    add_favourite(&conn, "p1", "a0").unwrap();
    add_favourite(&conn, "p2", "a1").unwrap();
    add_favourite(&conn, "p1", "a2").unwrap();
    assert_eq!(favourites(&conn), ["p2", "p1"]);

    remove_favourite(&conn, "p2").unwrap();
    remove_favourite(&conn, "never-was").unwrap();
    assert_eq!(favourites(&conn), ["p1"]);
}

#[test]
fn a_favourite_refuses_a_missing_page_or_a_malformed_key() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    assert!(!add_favourite(&conn, "gone", "a0").unwrap());
    assert!(matches!(add_favourite(&conn, "p1", "a 0"), Err(WorkspaceError::InvalidInput { .. })));
    assert!(favourites(&conn).is_empty());
}

// -----------------------------------------------------------------------------------------
// Recents
// -----------------------------------------------------------------------------------------

#[test]
fn lists_the_most_recent_first_and_keeps_only_as_many_as_asked() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2", "p3"]);
    record_open(&conn, "p1", 2, T0).unwrap();
    record_open(&conn, "p2", 2, T0 + 1).unwrap();
    record_open(&conn, "p3", 2, T0 + 2).unwrap();
    assert_eq!(load_recents(&conn, 10).unwrap(), ["p3", "p2"]);

    record_open(&conn, "p2", 2, T0 + 3).unwrap();
    assert_eq!(load_recents(&conn, 10).unwrap(), ["p2", "p3"]);
    assert_eq!(load_recents(&conn, 1).unwrap(), ["p2"]);
}

#[test]
fn keeps_the_order_of_opens_in_the_same_millisecond_or_after_the_clock_went_back() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2", "p3"]);
    record_open(&conn, "p1", 30, T0).unwrap();
    record_open(&conn, "p2", 30, T0).unwrap();
    record_open(&conn, "p3", 30, T0 - 500).unwrap();
    assert_eq!(load_recents(&conn, 30).unwrap(), ["p3", "p2", "p1"]);
}

#[test]
fn ignores_an_open_of_a_page_that_does_not_exist() {
    let conn = db::open_in_memory();
    record_open(&conn, "gone", 30, T0).unwrap();
    assert!(load_recents(&conn, 30).unwrap().is_empty());
}

// -----------------------------------------------------------------------------------------
// JSON values
// -----------------------------------------------------------------------------------------

#[test]
fn round_trips_views_and_device_state() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    let view = json!({ "camera": { "x": 1, "y": 2, "zoom": 1.5 } });
    assert!(save_page_view(&conn, "p1", &view).unwrap());
    assert_eq!(load_page_view(&conn, "p1").unwrap(), Some(view));
    assert_eq!(load_page_view(&conn, "p2").unwrap(), None);

    save_local_state(&conn, "tabs", &json!({ "tabs": ["/graph"], "active": 0 })).unwrap();
    save_local_state(&conn, "tabs", &json!({ "tabs": ["/"], "active": 0 })).unwrap();
    assert_eq!(load_local_state(&conn, "tabs").unwrap(), Some(json!({ "tabs": ["/"], "active": 0 })));
    assert_eq!(load_local_state(&conn, "missing").unwrap(), None);
}

#[test]
fn refuses_a_view_for_a_page_that_does_not_exist() {
    let conn = db::open_in_memory();
    assert!(!save_page_view(&conn, "gone", &json!({})).unwrap());
}

#[test]
fn saves_settings_one_by_one_leaving_the_others_as_they_are() {
    let conn = db::open_in_memory();
    save_settings(&conn, &BTreeMap::from([("theme".into(), json!("dark")), ("optimizeImages".into(), json!(true))])).unwrap();
    save_settings(&conn, &BTreeMap::from([("theme".into(), json!("light"))])).unwrap();
    assert_eq!(
        load_settings(&conn).unwrap(),
        BTreeMap::from([("optimizeImages".into(), json!(true)), ("theme".into(), json!("light"))])
    );
}

#[test]
fn a_value_that_no_longer_parses_reads_as_missing() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1"]);
    save_settings(&conn, &BTreeMap::from([("theme".into(), json!("dark"))])).unwrap();
    conn.execute("INSERT INTO settings (key, value) VALUES ('broken', '{ nope')", []).unwrap();
    conn.execute("INSERT INTO local_state (key, value) VALUES ('tabs', '[')", []).unwrap();
    conn.execute("INSERT INTO local_page_views (page_uuid, view) VALUES ('p1', 'x')", []).unwrap();

    assert_eq!(load_settings(&conn).unwrap(), BTreeMap::from([("theme".into(), json!("dark"))]));
    assert_eq!(load_local_state(&conn, "tabs").unwrap(), None);
    assert_eq!(load_page_view(&conn, "p1").unwrap(), None);
}

#[test]
fn a_page_takes_its_favourite_recent_and_view_along_when_deleted() {
    let conn = db::open_in_memory();
    add_pages(&conn, &["p1", "p2"]);
    add_favourite(&conn, "p1", "a0").unwrap();
    record_open(&conn, "p1", 30, T0).unwrap();
    record_open(&conn, "p2", 30, T0).unwrap();
    save_page_view(&conn, "p1", &json!({})).unwrap();

    delete_page(&conn, "p1", T0).unwrap();
    assert!(favourites(&conn).is_empty());
    assert_eq!(load_recents(&conn, 30).unwrap(), ["p2"]);
    assert_eq!(load_page_view(&conn, "p1").unwrap(), None);
}

#[test]
fn favourites_reach_the_webview_in_its_shape() {
    let row = FavouriteRow { uuid: "p1".into(), sort_key: "a0".into() };
    assert_eq!(serde_json::to_value(row).unwrap(), json!({ "uuid": "p1", "sortKey": "a0" }));
}
