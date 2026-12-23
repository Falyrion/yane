use super::*;
use rusqlite::params;
use std::sync::atomic::{AtomicUsize, Ordering};

// -----------------------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------------------

// A fresh folder in the system's temp folder, deleted again when dropped. Tests run in
// parallel, so each gets its own.
struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("yane-db-test-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    fn db(&self) -> PathBuf {
        self.0.join("workspace.db")
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn query_i64(conn: &Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

fn count(conn: &Connection, table: &str) -> i64 {
    query_i64(conn, &format!("SELECT count(*) FROM {table}"))
}

fn add_page(conn: &Connection, uuid: &str, parent: Option<&str>) {
    conn.execute(
        "INSERT INTO pages (uuid, type, title, parent_uuid, sort_key, created_at, updated_at)
         VALUES (?1, 'note', ?1, ?2, 'a0', 0, 0)",
        params![uuid, parent],
    )
    .unwrap();
}

fn add_media(conn: &Connection, uuid: &str) {
    conn.execute(
        "INSERT INTO media (uuid, kind, ext, size, created_at) VALUES (?1, 'image', 'webp', 10, 0)",
        [uuid],
    )
    .unwrap();
}

// A workspace database at `path` with enough pages to span many database pages, closed.
fn fill_and_close(path: &Path) {
    let conn = create(path).unwrap();
    for i in 0..200 {
        add_page(&conn, &format!("page-{i}"), None);
    }
    close(conn).unwrap();
}

// Writes a wrong count of free pages into the file's header: SQLite still reads the file,
// but its integrity check reports the mismatch as a problem.
fn miscount_free_pages(path: &Path) {
    let mut bytes = std::fs::read(path).unwrap();
    bytes[36..40].copy_from_slice(&7u32.to_be_bytes());
    std::fs::write(path, bytes).unwrap();
}

// Overwrites the middle of the file, past its header, as a disk error might.
pub(crate) fn damage_pages(path: &Path) {
    let mut bytes = std::fs::read(path).unwrap();
    let start = bytes.len() / 2;
    let end = (start + 8192).min(bytes.len());
    bytes[start..end].fill(0xA5);
    std::fs::write(path, bytes).unwrap();
}

// -----------------------------------------------------------------------------------------
// Creating, opening and closing
// -----------------------------------------------------------------------------------------

#[test]
fn creates_a_database_with_the_current_schema() {
    let dir = TempDir::new();
    let conn = create(&dir.db()).unwrap();

    assert_eq!(query_i64(&conn, "PRAGMA application_id"), APPLICATION_ID as i64);
    assert_eq!(query_i64(&conn, "PRAGMA user_version"), SCHEMA_VERSION as i64);

    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(
        tables,
        [
            "embedded_boards", "favourites", "local_page_index", "local_page_index_config", "local_page_index_data",
            "local_page_index_docsize", "local_page_index_idx", "local_page_texts", "local_page_views", "local_recents",
            "local_state", "media", "media_refs", "page_contents", "page_links", "pages", "settings", "workspace_meta",
        ]
    );
}

#[test]
fn reopens_a_closed_database_with_its_data() {
    let dir = TempDir::new();
    let conn = create(&dir.db()).unwrap();
    add_page(&conn, "p1", None);
    close(conn).unwrap();

    let conn = open(&dir.db()).unwrap();
    assert_eq!(count(&conn, "pages"), 1);
    assert_eq!(query_i64(&conn, "PRAGMA user_version"), SCHEMA_VERSION as i64);
}

#[test]
fn configures_every_connection() {
    let dir = TempDir::new();
    close(create(&dir.db()).unwrap()).unwrap();
    let conn = open(&dir.db()).unwrap();

    let mode: String = conn.query_row("PRAGMA journal_mode", [], |row| row.get(0)).unwrap();
    assert_eq!(mode, "wal");
    assert_eq!(query_i64(&conn, "PRAGMA foreign_keys"), 1);
    assert_eq!(query_i64(&conn, "PRAGMA synchronous"), 1); // NORMAL
}

#[test]
fn closing_empties_the_write_ahead_log() {
    let dir = TempDir::new();
    let conn = create(&dir.db()).unwrap();
    for i in 0..100 {
        add_page(&conn, &format!("p{i}"), None);
    }
    let [_, wal, shm] = database_files(&dir.db());
    assert!(wal.exists(), "writes in WAL mode go to the log first");

    close(conn).unwrap();
    let wal_len = std::fs::metadata(&wal).map(|m| m.len()).unwrap_or(0);
    assert_eq!(wal_len, 0, "the log is moved into the database file on close");
    assert!(!shm.exists(), "the last connection to close removes the shared-memory file");

    // The database file alone holds everything: a copy of just that file opens complete.
    let copy = dir.0.join("copy.db");
    std::fs::copy(dir.db(), &copy).unwrap();
    assert_eq!(count(&open(&copy).unwrap(), "pages"), 100);
}

#[test]
fn create_refuses_an_existing_file() {
    let dir = TempDir::new();
    std::fs::write(dir.db(), "notes").unwrap();

    assert!(matches!(create(&dir.db()), Err(DbError::AlreadyExists)));
    assert_eq!(std::fs::read_to_string(dir.db()).unwrap(), "notes", "the file is left as it was");
}

#[test]
fn open_refuses_a_missing_file_without_creating_one() {
    let dir = TempDir::new();

    assert!(matches!(open(&dir.db()), Err(DbError::Missing)));
    assert!(!dir.db().exists());
}

#[test]
fn open_refuses_a_file_that_isnt_a_database_as_damaged() {
    let dir = TempDir::new();
    let text = "This is not a database, just a text file that is long enough to have a header.";
    std::fs::write(dir.db(), text).unwrap();

    assert!(matches!(open(&dir.db()), Err(DbError::Damaged)));
    assert!(matches!(check(&dir.db()), Err(DbError::Damaged)));
    assert_eq!(std::fs::read_to_string(dir.db()).unwrap(), text);
}

#[test]
fn open_refuses_a_database_with_damaged_pages_and_leaves_it_alone() {
    let dir = TempDir::new();
    fill_and_close(&dir.db());
    assert!(check(&dir.db()).is_ok());

    damage_pages(&dir.db());
    let damaged = std::fs::read(dir.db()).unwrap();
    assert!(matches!(open(&dir.db()), Err(DbError::Damaged)));
    assert!(matches!(check(&dir.db()), Err(DbError::Damaged)));
    assert_eq!(std::fs::read(dir.db()).unwrap(), damaged);
}

#[test]
fn open_refuses_a_database_its_integrity_check_finds_problems_in() {
    let dir = TempDir::new();
    fill_and_close(&dir.db());
    miscount_free_pages(&dir.db());
    let damaged = std::fs::read(dir.db()).unwrap();

    assert!(matches!(open(&dir.db()), Err(DbError::Damaged)));
    assert!(matches!(check(&dir.db()), Err(DbError::Damaged)));
    assert_eq!(std::fs::read(dir.db()).unwrap(), damaged);
}

#[test]
fn write_copy_makes_a_copy_check_takes_without_changing_it() {
    let dir = TempDir::new();
    let conn = create(&dir.db()).unwrap();
    add_page(&conn, "kept", None);
    let copy = dir.0.join("copy.db");
    write_copy(&conn, &copy).unwrap();
    add_page(&conn, "after", None);

    let before = std::fs::read(&copy).unwrap();
    // The header's read and write versions: 1 is rollback mode, 2 WAL.
    assert_eq!(before[18..20], [1, 1]);
    assert!(check(&copy).is_ok());
    assert_eq!(std::fs::read(&copy).unwrap(), before);
    let [_, wal, shm] = database_files(&copy);
    assert!(!wal.exists() && !shm.exists());

    let opened = open(&copy).unwrap();
    assert_eq!(count(&opened, "pages"), 1);
    assert!(matches!(write_copy(&conn, &copy), Err(DbError::Sqlite(_))), "the target must not exist");
    assert!(matches!(check(&dir.0.join("missing.db")), Err(DbError::Missing)));
}

#[test]
fn open_refuses_another_apps_database_and_leaves_it_alone() {
    let dir = TempDir::new();
    {
        let other = Connection::open(dir.db()).unwrap();
        other.execute_batch("CREATE TABLE things (x); INSERT INTO things VALUES (1);").unwrap();
    }

    assert!(matches!(open(&dir.db()), Err(DbError::NotAWorkspace)));

    let other = Connection::open(dir.db()).unwrap();
    let mode: String = other.query_row("PRAGMA journal_mode", [], |row| row.get(0)).unwrap();
    assert_eq!(mode, "delete", "not switched to WAL");
    assert_eq!(query_i64(&other, "PRAGMA user_version"), 0, "not migrated");
    assert_eq!(count(&other, "sqlite_schema"), 1, "no tables added");
}

#[test]
fn open_refuses_a_database_from_a_newer_version() {
    let dir = TempDir::new();
    let conn = create(&dir.db()).unwrap();
    conn.pragma_update(None, "user_version", SCHEMA_VERSION + 1).unwrap();
    close(conn).unwrap();

    match open(&dir.db()) {
        Err(DbError::TooNew { found, supported }) => {
            assert_eq!(found, SCHEMA_VERSION + 1);
            assert_eq!(supported, SCHEMA_VERSION);
        }
        other => panic!("expected TooNew, got {other:?}"),
    }
}

// -----------------------------------------------------------------------------------------
// Migrations
// -----------------------------------------------------------------------------------------

#[test]
fn migrating_an_up_to_date_database_changes_nothing() {
    let mut conn = open_in_memory();
    add_page(&conn, "p1", None);

    migrate(&mut conn).unwrap();
    assert_eq!(count(&conn, "pages"), 1);
    assert_eq!(query_i64(&conn, "PRAGMA user_version"), SCHEMA_VERSION as i64);
}

#[test]
fn a_failing_migration_leaves_the_database_at_the_version_before_it() {
    let mut conn = Connection::open_in_memory().unwrap();
    configure(&conn).unwrap();
    let migrations = ["CREATE TABLE first (x);", "CREATE TABLE second (x); SELECT * FROM missing_table;"];

    assert!(matches!(run_migrations(&mut conn, &migrations), Err(DbError::Sqlite(_))));
    assert_eq!(query_i64(&conn, "PRAGMA user_version"), 1);
    assert_eq!(count(&conn, "sqlite_schema WHERE name = 'first'"), 1, "the first migration stays");
    assert_eq!(count(&conn, "sqlite_schema WHERE name = 'second'"), 0, "the failed one is rolled back whole");
}

#[test]
fn a_migration_that_breaks_references_is_rolled_back() {
    let mut conn = Connection::open_in_memory().unwrap();
    configure(&conn).unwrap();
    // Deferred, a broken reference only fails at commit. The check catches it before.
    let migrations = [
        "CREATE TABLE parents (id TEXT PRIMARY KEY); CREATE TABLE children (parent TEXT REFERENCES parents(id));",
        "PRAGMA defer_foreign_keys = ON; INSERT INTO children VALUES ('nobody');",
    ];

    assert!(matches!(run_migrations(&mut conn, &migrations), Err(DbError::BrokenReferences)));
    assert_eq!(query_i64(&conn, "PRAGMA user_version"), 1);
    assert_eq!(count(&conn, "children"), 0);
}

#[test]
fn migrations_are_numbered_like_their_files() {
    // A guard for adding migrations: MIGRATIONS must list every file, in order.
    let mut files: Vec<String> = std::fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/db/migrations"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    files.sort();

    assert_eq!(files.len(), MIGRATIONS.len());
    for (index, file) in files.iter().enumerate() {
        assert!(file.starts_with(&format!("{:03}_", index + 1)), "{file} is out of order");
        assert!(file.ends_with(".sql"));
    }
}

// -----------------------------------------------------------------------------------------
// Schema behaviour the app relies on
// -----------------------------------------------------------------------------------------

#[test]
fn deleting_a_page_deletes_its_subtree_and_everything_that_belongs_to_it() {
    let conn = open_in_memory();
    add_page(&conn, "root", None);
    add_page(&conn, "child", Some("root"));
    add_page(&conn, "grandchild", Some("child"));
    add_page(&conn, "other", None);
    add_media(&conn, "img");

    conn.execute_batch(
        "INSERT INTO page_contents VALUES ('child', '{}', 1, 0);
         INSERT INTO embedded_boards VALUES ('board', 'grandchild', '{}', 1, 0);
         INSERT INTO page_links VALUES ('other', 'child'), ('child', 'other');
         INSERT INTO media_refs VALUES ('img', 'grandchild'), ('img', 'other');
         INSERT INTO favourites VALUES ('child', 'a0');
         INSERT INTO local_recents VALUES ('grandchild', 0);
         INSERT INTO local_page_views VALUES ('child', '{}');",
    )
    .unwrap();

    conn.execute("DELETE FROM pages WHERE uuid = 'root'", []).unwrap();

    let pages: Vec<String> = conn
        .prepare("SELECT uuid FROM pages")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(pages, ["other"]);
    for table in ["page_contents", "embedded_boards", "page_links", "favourites", "local_recents", "local_page_views"] {
        assert_eq!(count(&conn, table), 0, "{table} should be empty");
    }
    assert_eq!(count(&conn, "media_refs"), 1, "only the other page's ref is left");
    assert_eq!(count(&conn, "media"), 1, "media files are only collected later, never by cascade");
}

#[test]
fn deleting_a_banner_image_clears_the_banner() {
    let conn = open_in_memory();
    add_media(&conn, "img");
    add_page(&conn, "p1", None);
    conn.execute("UPDATE pages SET banner_media = 'img', banner_offset_y = 50 WHERE uuid = 'p1'", []).unwrap();

    conn.execute("DELETE FROM media WHERE uuid = 'img'", []).unwrap();
    let banner: Option<String> = conn.query_row("SELECT banner_media FROM pages", [], |row| row.get(0)).unwrap();
    assert_eq!(banner, None);
}

#[test]
fn references_to_missing_rows_are_refused() {
    let conn = open_in_memory();
    add_page(&conn, "p1", None);

    let refused = [
        "INSERT INTO pages (uuid, type, title, parent_uuid, sort_key, created_at, updated_at) VALUES ('p2', 'note', '', 'gone', 'a0', 0, 0)",
        "INSERT INTO page_contents VALUES ('gone', '{}', 1, 0)",
        "INSERT INTO embedded_boards VALUES ('b', 'gone', '{}', 1, 0)",
        "INSERT INTO page_links VALUES ('p1', 'gone')",
        "INSERT INTO media_refs VALUES ('gone', 'p1')",
        "UPDATE pages SET banner_media = 'gone'",
    ];
    for sql in refused {
        assert!(conn.execute(sql, []).is_err(), "should be refused: {sql}");
    }
}

#[test]
fn values_outside_their_allowed_set_are_refused() {
    let conn = open_in_memory();
    add_page(&conn, "p1", None);

    let refused = [
        "INSERT INTO pages (uuid, type, title, sort_key, created_at, updated_at) VALUES ('p2', 'folder', '', 'a0', 0, 0)",
        "INSERT INTO media (uuid, kind, ext, size, created_at) VALUES ('m', 'video', 'mp4', 1, 0)",
        "UPDATE pages SET parent_uuid = 'p1' WHERE uuid = 'p1'",
    ];
    for sql in refused {
        assert!(conn.execute(sql, []).is_err(), "should be refused: {sql}");
    }
}

#[test]
fn a_workspace_from_before_search_gets_its_pages_indexed_when_opened() {
    use crate::workspace::{database_path, OpenWorkspace, APP_DIR};
    let dir = TempDir::new();
    std::fs::create_dir_all(dir.0.join(APP_DIR)).unwrap();
    {
        let mut conn = Connection::open(database_path(&dir.0)).unwrap();
        configure(&conn).unwrap();
        conn.pragma_update(None, "application_id", APPLICATION_ID).unwrap();
        run_migrations(&mut conn, &MIGRATIONS[..1]).unwrap();
        add_page(&conn, "p1", None);
        conn.execute(
            "INSERT INTO page_contents VALUES ('p1', '{\"type\":\"doc\",\"content\":[{\"type\":\"text\",\"text\":\"words\"}]}', 1, 0)",
            [],
        )
        .unwrap();
        close(conn).unwrap();
    }

    let workspace = OpenWorkspace::open(&dir.0).unwrap();
    assert_eq!(query_i64(&workspace.conn, "PRAGMA user_version"), SCHEMA_VERSION as i64);
    assert_eq!(count(&workspace.conn, "local_page_index WHERE local_page_index MATCH 'words'"), 1);
    workspace.close().unwrap();
    // The index is part of what a copy holds.
    assert!(check(&database_path(&dir.0)).is_ok());
}

// -----------------------------------------------------------------------------------------
// Repairing the search tables
// -----------------------------------------------------------------------------------------

#[test]
fn damage_is_repaired_only_when_it_is_in_the_search_tables() {
    let dir = TempDir::new();
    let conn = create(&dir.db()).unwrap();
    for i in 0..20 {
        let page = format!("page-{i}");
        add_page(&conn, &page, None);
        conn.execute("INSERT INTO page_contents VALUES (?1, ?2, 1, 0)", params![page, "content ".repeat(20)]).unwrap();
        let words: String = (0..60).map(|n| format!("word{} ", i * 60 + n)).collect();
        conn.execute("INSERT INTO local_page_texts (page_uuid, title, body) VALUES (?1, ?1, ?2)", params![page, words]).unwrap();
    }
    // Which table or index each page of the file belongs to.
    let owners: Vec<(usize, String)> = conn
        .prepare("SELECT pageno, (SELECT tbl_name FROM sqlite_schema s WHERE s.name = dbstat.name) FROM dbstat ORDER BY pageno")
        .unwrap()
        .query_map([], |row| Ok((row.get::<_, i64>(0)? as usize, row.get::<_, Option<String>>(1)?.unwrap_or_default())))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    let page_size = query_i64(&conn, "PRAGMA page_size") as usize;
    close(conn).unwrap();
    let sound = std::fs::read(dir.db()).unwrap();

    let is_search = |owner: &str| owner == "local_page_texts" || owner.starts_with("local_page_index");
    assert!(owners.iter().filter(|(_, owner)| is_search(owner)).count() > 10);
    assert!(owners.iter().filter(|(_, owner)| !is_search(owner)).count() > 10);
    for (page, owner) in owners.iter().filter(|(page, _)| *page > 1) {
        let mut bytes = sound.clone();
        bytes[(page - 1) * page_size..page * page_size].fill(0xA5);
        std::fs::write(dir.db(), &bytes).unwrap();

        if is_search(owner) {
            let conn = open(&dir.db()).unwrap_or_else(|err| panic!("page {page} of {owner} should be repaired: {err}"));
            assert_eq!((count(&conn, "pages"), count(&conn, "page_contents")), (20, 20));
            assert_eq!(count(&conn, "local_page_texts"), 0, "made anew");
            assert_eq!(query_i64(&conn, "PRAGMA application_id"), APPLICATION_ID as i64);
            assert_eq!(query_i64(&conn, "PRAGMA user_version"), SCHEMA_VERSION as i64);
            conn.execute("INSERT INTO local_page_texts (page_uuid, title, body) VALUES ('page-0', '', 'again')", []).unwrap();
            assert_eq!(count(&conn, "local_page_index WHERE local_page_index MATCH 'again'"), 1);
            close(conn).unwrap();
            assert!(check(&dir.db()).is_ok());
        } else {
            assert!(matches!(open(&dir.db()), Err(DbError::Damaged)), "page {page} of {owner} should be refused");
            assert!(std::fs::read(dir.db()).unwrap() == bytes, "the file is left as it was");
        }
    }
}

#[test]
fn a_workspace_with_a_damaged_search_index_opens_and_is_indexed_again() {
    use crate::workspace::{create, database_path, OpenWorkspace};
    for table in ["local_page_index_data", "local_page_index_config"] {
        let dir = TempDir::new();
        create(&dir.0, "Notes").unwrap();
        let workspace = OpenWorkspace::open(&dir.0).unwrap();
        add_page(&workspace.conn, "words", None);
        workspace.close().unwrap();
        OpenWorkspace::open(&dir.0).unwrap().close().unwrap(); // indexes the page
        {
            let conn = Connection::open(database_path(&dir.0)).unwrap();
            assert_eq!(count(&conn, "local_page_index WHERE local_page_index MATCH 'words'"), 1);
            conn.execute(&format!("DELETE FROM {table}"), []).unwrap();
        }
        assert!(matches!(check(&database_path(&dir.0)), Err(DbError::Damaged)), "{table}");

        let workspace = OpenWorkspace::open(&dir.0).unwrap();
        assert_eq!(count(&workspace.conn, "local_page_index WHERE local_page_index MATCH 'words'"), 1, "{table}");
    }
}
