use super::*;
use crate::content::{save_board, save_page_content, ContentSave, StoredBoard};
use crate::db;
use crate::pages::{create_page, delete_page, NewPage};
use crate::workspace::now_ms;
use std::sync::atomic::{AtomicUsize, Ordering};

const T0: i64 = 1000;
const DAY: i64 = 24 * 60 * 60 * 1000;

const A: &str = "00000000-0000-4000-8000-00000000000a";
const B: &str = "00000000-0000-4000-8000-00000000000b";
const C: &str = "00000000-0000-4000-8000-00000000000c";

// A fresh workspace folder in the system's temp folder, deleted again when dropped.
struct TempRoot(PathBuf);

impl TempRoot {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("yane-media-test-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        TempRoot(dir)
    }

    // Writes a file into media/<folder>/.
    fn write(&self, folder: &str, name: &str) -> PathBuf {
        let dir = self.0.join(MEDIA_DIR).join(folder);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, b"x").unwrap();
        path
    }
}

impl Drop for TempRoot {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn image(uuid: &str) -> NewMedia {
    NewMedia { uuid: uuid.into(), kind: "image".into(), ext: "webp".into() }
}

// Writes the image's file into `root` and registers it.
fn register(conn: &Connection, root: &TempRoot, uuid: &str, now: i64) {
    root.write("images", &webp(uuid));
    register_media(conn, &root.0, &image(uuid), now).unwrap();
}

fn webp(uuid: &str) -> String {
    format!("{uuid}.webp")
}

fn using(files: &[&str]) -> String {
    let blocks: Vec<_> = files.iter().map(|f| serde_json::json!({ "type": "image", "attrs": { "src": webp(f) } })).collect();
    serde_json::json!({ "type": "doc", "content": blocks }).to_string()
}

fn add_page(conn: &Connection, uuid: &str, content: String) {
    let page = NewPage {
        uuid: uuid.into(),
        page_type: "note".into(),
        title: uuid.into(),
        icon: None,
        banner: None,
        parent_uuid: None,
        sort_key: "a0".into(),
        content,
        content_version: 1,
        links: vec![],
        boards: vec![],
    };
    create_page(conn, &page, T0).unwrap().expect("created");
}

fn unused_since(conn: &Connection, uuid: &str) -> Option<i64> {
    conn.query_row("SELECT unused_since FROM media WHERE uuid = ?1", [uuid], |row| row.get(0)).unwrap()
}

fn known(conn: &Connection) -> Vec<String> {
    let mut stmt = conn.prepare("SELECT uuid FROM media ORDER BY uuid").unwrap();
    stmt.query_map([], |row| row.get(0)).unwrap().collect::<Result<_, _>>().unwrap()
}

// -----------------------------------------------------------------------------------------
// Names and registering
// -----------------------------------------------------------------------------------------

#[test]
fn tells_media_file_names_from_other_text() {
    assert_eq!(split_file_name(&webp(A)), Some((A, "webp")));
    for text in [
        "photo.webp",
        A,
        "00000000-0000-4000-8000-00000000000A.webp", // upper case: not one the app made
        &format!("{A}.WEBP"),
        &format!("{A}."),
        &format!("{A}.toolongext"),
        &format!("https://example.com/{A}.webp"),
        &format!("{A}.tar.gz"),
    ] {
        assert_eq!(split_file_name(text), None, "{text:?}");
    }
}

#[test]
fn a_registered_file_gets_its_size_from_the_file() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    let size: i64 = conn.query_row("SELECT size FROM media WHERE uuid = ?1", [A], |row| row.get(0)).unwrap();
    assert_eq!(size, 1);
}

#[test]
fn a_registered_file_is_unused_until_a_page_uses_it() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    assert_eq!(unused_since(&conn, A), Some(T0));
}

#[test]
fn registering_a_known_uuid_again_leaves_it_as_it_is() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    add_page(&conn, "p1", using(&[A]));
    root.write("images", &format!("{A}.png"));
    register_media(&conn, &root.0, &NewMedia { ext: "png".into(), ..image(A) }, T0 + DAY).unwrap();
    let ext: String = conn.query_row("SELECT ext FROM media WHERE uuid = ?1", [A], |row| row.get(0)).unwrap();
    assert_eq!((ext.as_str(), unused_since(&conn, A)), ("webp", None));
}

#[test]
fn refuses_what_is_no_media_file() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    for media in [
        NewMedia { uuid: "img".into(), ..image(A) },
        NewMedia { kind: "video".into(), ..image(A) },
        NewMedia { ext: "".into(), ..image(A) },
        NewMedia { ext: "web/p".into(), ..image(A) },
        image(B), // no file
    ] {
        assert!(matches!(register_media(&conn, &root.0, &media, T0), Err(WorkspaceError::InvalidInput { .. })), "{media:?}");
    }
    assert!(known(&conn).is_empty());
}

// -----------------------------------------------------------------------------------------
// Refs
// -----------------------------------------------------------------------------------------

#[test]
fn a_page_uses_the_files_named_anywhere_in_its_body_with_the_right_extension() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    for uuid in [A, B, C] {
        register(&conn, &root, uuid, T0);
    }
    let body = serde_json::json!({
        "deep": [{ "pdf": { "src": webp(A) } }],
        "wrongExt": format!("{B}.png"),
        "text": format!("see {C}.webp"),
    });
    add_page(&conn, "p1", body.to_string());
    assert_eq!((unused_since(&conn, A), unused_since(&conn, B), unused_since(&conn, C)), (None, Some(T0), Some(T0)));
}

#[test]
fn files_shared_by_pages_stay_in_use_while_one_uses_them() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    add_page(&conn, "p1", using(&[A]));
    add_page(&conn, "p2", using(&[A]));
    let save = ContentSave { content: using(&[]), content_version: 1, links: vec![] };
    save_page_content(&conn, "p1", &save, T0 + DAY).unwrap();
    assert_eq!(unused_since(&conn, A), None);
    delete_page(&conn, "p2", T0 + 2 * DAY).unwrap();
    assert_eq!(unused_since(&conn, A), Some(T0 + 2 * DAY));
}

#[test]
fn an_unused_file_keeps_the_time_it_became_unused() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    add_page(&conn, "p1", using(&[]));
    let save = ContentSave { content: using(&[]), content_version: 1, links: vec![] };
    save_page_content(&conn, "p1", &save, T0 + DAY).unwrap();
    assert_eq!(unused_since(&conn, A), Some(T0), "its grace period isn't restarted");
}

#[test]
fn a_board_that_does_not_parse_keeps_the_files_its_note_used() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    add_page(&conn, "note", using(&[]));
    save_board(&conn, "note", "b1", &StoredBoard { scene: using(&[A]), content_version: 1 }, T0).unwrap();
    save_board(&conn, "note", "b1", &StoredBoard { scene: "{ broken".into(), content_version: 1 }, T0 + DAY).unwrap();
    assert_eq!(unused_since(&conn, A), None);
}

// -----------------------------------------------------------------------------------------
// Collecting
// -----------------------------------------------------------------------------------------

#[test]
fn deletes_files_unused_for_the_grace_period_rows_first() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    let old = root.write("images", &webp(A));
    let recent = root.write("images", &webp(B));
    let used = root.write("images", &webp(C));
    register(&conn, &root, A, T0);
    register(&conn, &root, B, T0 + DAY);
    register(&conn, &root, C, T0);
    add_page(&conn, "p1", using(&[C]));

    let collected = collect_unused_media(&conn, &root.0, DAY, T0 + DAY).unwrap();
    assert_eq!(collected, Collected { unused: vec![webp(A)], unregistered: vec![] });
    assert_eq!(known(&conn), [B, C]);
    assert!(!old.exists());
    assert!(recent.exists() && used.exists());
}

#[test]
fn a_file_already_gone_still_has_its_row_deleted() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    register(&conn, &root, A, T0);
    std::fs::remove_file(root.0.join(MEDIA_DIR).join("images").join(webp(A))).unwrap();
    let collected = collect_unused_media(&conn, &root.0, DAY, T0 + DAY).unwrap();
    assert_eq!(collected.unused, [webp(A)]);
    assert!(known(&conn).is_empty());
}

#[test]
fn deletes_old_files_that_have_no_row_in_every_kind_of_folder() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    let files = [root.write("images", &webp(A)), root.write("pdf", "stray.pdf"), root.write("html", "x.html.tmp")];
    let registered = root.write("images", &webp(B));
    register_media(&conn, &root.0, &image(B), now_ms()).unwrap();
    add_page(&conn, "p1", using(&[B]));
    std::fs::create_dir_all(root.0.join(MEDIA_DIR).join("images").join("sub")).unwrap();

    // Written just now, so not old yet.
    let collected = collect_unused_media(&conn, &root.0, DAY, now_ms()).unwrap();
    assert_eq!(collected, Collected::default());
    assert!(files.iter().all(|f| f.exists()));

    let collected = collect_unused_media(&conn, &root.0, DAY, now_ms() + 2 * DAY).unwrap();
    assert_eq!(collected.unregistered, [webp(A), "stray.pdf".to_string(), "x.html.tmp".to_string()]);
    assert!(files.iter().all(|f| !f.exists()));
    assert!(registered.exists(), "a file with a row is never swept as unregistered");
    assert!(root.0.join(MEDIA_DIR).join("images").join("sub").is_dir(), "folders are left alone");
}

#[test]
fn a_workspace_without_media_folders_collects_nothing() {
    let conn = db::open_in_memory();
    let root = TempRoot::new();
    assert_eq!(collect_unused_media(&conn, &root.0, DAY, T0).unwrap(), Collected::default());
}
