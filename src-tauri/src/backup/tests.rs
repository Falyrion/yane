use super::*;
use crate::workspace::{create, OpenWorkspace};
use std::sync::atomic::{AtomicUsize, Ordering};

// -----------------------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------------------

// A fresh folder in the system's temp folder, deleted again when dropped.
struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("yane-backup-test-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    fn path(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

// 2026-12-22 12:00:00 UTC.
const NOW: i64 = 1_797_940_800_000;
const HOUR_MS: i64 = 60 * 60 * 1000;

fn add_pages(conn: &rusqlite::Connection, prefix: &str, n: usize) {
    for i in 0..n {
        conn.execute(
            "INSERT INTO pages (uuid, type, title, parent_uuid, sort_key, created_at, updated_at)
             VALUES (?1, 'note', ?1, NULL, 'a0', 0, 0)",
            [format!("{prefix}-{i}")],
        )
        .unwrap();
    }
}

fn page_count(conn: &rusqlite::Connection) -> i64 {
    conn.query_row("SELECT count(*) FROM pages", [], |row| row.get(0)).unwrap()
}

// A workspace in `root` with `pages` pages, closed, and without the snapshot opening it made.
fn workspace_with_pages(root: &Path, pages: usize) {
    create(root, "Notes").unwrap();
    let workspace = OpenWorkspace::open(root).unwrap();
    add_pages(&workspace.conn, "page", pages);
    workspace.close().unwrap();
    let _ = std::fs::remove_dir_all(backup_dir(root));
}

// Snapshot of the closed workspace in `root` made at `at`.
fn snapshot_at(root: &Path, at: i64) -> BackupInfo {
    let conn = crate::db::open(&database_path(root)).unwrap();
    let made = snapshot_if_due(&conn, root, at).unwrap().expect("a snapshot is due");
    crate::db::close(conn).unwrap();
    made
}

fn names(snapshots: &[BackupInfo]) -> Vec<String> {
    snapshots.iter().map(|s| s.name.clone()).collect()
}

fn files_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

// -----------------------------------------------------------------------------------------
// Names
// -----------------------------------------------------------------------------------------

#[test]
fn snapshot_names_read_as_utc_times_and_back() {
    assert_eq!(date_of(0), "1970-01-01");
    assert_eq!(date_of(NOW), "2026-12-22");
    assert_eq!(date_of(-1), "1969-12-31");
    assert_eq!(snapshot_name(NOW + 34 * 60_000 + 56_000), "workspace-2026-12-22-123456.db");

    for ms in [0, NOW, NOW + 999, 951_782_400_000 /* 2000-02-29 */, 4_107_542_399_000 /* 2100-02-28 23:59:59 */] {
        let whole = ms - ms.rem_euclid(1000);
        assert_eq!(parse_snapshot_name(&snapshot_name(ms)), Some(whole), "{}", snapshot_name(ms));
    }
}

#[test]
fn other_names_are_never_taken_for_snapshots() {
    for name in [
        "workspace-2026-02-30-120000.db",
        "workspace-2026-13-01-120000.db",
        "workspace-2026-12-22-240000.db",
        "workspace-2026-12-22-12000.db",
        "workspace-2026-12-22-120000.db.tmp",
        "workspace-2026-12-22-1200+0.db",
        "workspace-damaged-2026-12-22-120000.db",
        "workspace.db",
        "notes.txt",
    ] {
        assert_eq!(parse_snapshot_name(name), None, "{name}");
    }
}

// -----------------------------------------------------------------------------------------
// Snapshots
// -----------------------------------------------------------------------------------------

#[test]
fn a_snapshot_is_made_once_a_day_and_holds_the_database() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 3);
    let conn = crate::db::open(&database_path(&dir.0)).unwrap();

    let first = snapshot_if_due(&conn, &dir.0, NOW).unwrap().unwrap();
    assert_eq!(first, BackupInfo { name: "workspace-2026-12-22-120000.db".into(), created_at: NOW });
    add_pages(&conn, "later", 2);
    assert_eq!(snapshot_if_due(&conn, &dir.0, NOW + 23 * HOUR_MS).unwrap(), None);
    let second = snapshot_if_due(&conn, &dir.0, NOW + 24 * HOUR_MS).unwrap().unwrap();
    assert_eq!(names(&list_snapshots(&dir.0)), [second.name.clone(), first.name.clone()]);
    assert_eq!(files_in(&backup_dir(&dir.0)), [first.name.clone(), second.name.clone()], "no temp file is left");

    let old = crate::db::open(&backup_dir(&dir.0).join(&first.name)).unwrap();
    assert_eq!(page_count(&old), 3);
    let new = crate::db::open(&backup_dir(&dir.0).join(&second.name)).unwrap();
    assert_eq!(page_count(&new), 5);
}

#[test]
fn a_snapshot_from_the_future_doesnt_count_as_recent() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 1);
    snapshot_at(&dir.0, NOW + 5 * HOUR_MS);
    assert!(snapshot_at(&dir.0, NOW).created_at == NOW);
}

#[test]
fn opening_a_workspace_makes_a_snapshot_when_none_is_recent() {
    let dir = TempDir::new();
    create(&dir.0, "Notes").unwrap();
    OpenWorkspace::open(&dir.0).unwrap().close().unwrap();
    assert_eq!(list_snapshots(&dir.0).len(), 1);
    OpenWorkspace::open(&dir.0).unwrap().close().unwrap();
    assert_eq!(list_snapshots(&dir.0).len(), 1);
}

#[test]
fn rotation_keeps_the_newest_of_the_last_seven_days_and_four_weeks() {
    let dir = TempDir::new();
    std::fs::create_dir_all(backup_dir(&dir.0)).unwrap();
    // Two a day for 40 days, at 08:00 and 20:00, from 2026-12-22 back. 2026-12-22 is a
    // Tuesday.
    let today = NOW - 12 * HOUR_MS;
    for day in 0..40 {
        for hour in [8, 20] {
            let at = today - day * DAY_MS + hour * HOUR_MS;
            std::fs::write(backup_dir(&dir.0).join(snapshot_name(at)), b"").unwrap();
        }
    }
    std::fs::write(backup_dir(&dir.0).join("notes.txt"), b"mine").unwrap();

    let removed = rotate(&dir.0);
    let kept = names(&list_snapshots(&dir.0));
    assert_eq!(
        kept,
        [
            // The newest of each of the last 7 days...
            "workspace-2026-12-22-200000.db",
            "workspace-2026-12-21-200000.db",
            "workspace-2026-12-20-200000.db",
            "workspace-2026-12-19-200000.db",
            "workspace-2026-12-18-200000.db",
            "workspace-2026-12-17-200000.db",
            "workspace-2026-12-16-200000.db",
            // ...and of each of the last 4 weeks, Monday to Sunday (the first two already are).
            "workspace-2026-12-13-200000.db",
            "workspace-2026-12-06-200000.db",
        ]
    );
    assert_eq!(removed.len(), 80 - kept.len());
    assert!(backup_dir(&dir.0).join("notes.txt").is_file());
    assert!(rotate(&dir.0).is_empty());
}

#[test]
fn rotation_counts_days_that_have_a_snapshot_not_calendar_days() {
    let dir = TempDir::new();
    std::fs::create_dir_all(backup_dir(&dir.0)).unwrap();
    // One every 10 days: each is the newest of its day and of its week.
    for i in 0..10 {
        std::fs::write(backup_dir(&dir.0).join(snapshot_name(NOW - i * 10 * DAY_MS)), b"").unwrap();
    }
    rotate(&dir.0);
    assert_eq!(list_snapshots(&dir.0).len(), 7);
}

// -----------------------------------------------------------------------------------------
// A damaged database and restoring
// -----------------------------------------------------------------------------------------

#[test]
fn a_damaged_database_offers_the_newest_sound_snapshot_and_restoring_it_works() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 200);
    let older = snapshot_at(&dir.0, NOW - 2 * DAY_MS);
    {
        let conn = crate::db::open(&database_path(&dir.0)).unwrap();
        add_pages(&conn, "newer", 5);
        crate::db::close(conn).unwrap();
    }
    let newer = snapshot_at(&dir.0, NOW - DAY_MS);
    // The newest snapshot is damaged as well, so the one before it is offered.
    let newest = snapshot_at(&dir.0, NOW);
    crate::db::tests::damage_pages(&backup_dir(&dir.0).join(&newest.name));
    crate::db::tests::damage_pages(&database_path(&dir.0));
    let damaged = std::fs::read(database_path(&dir.0)).unwrap();

    let err = OpenWorkspace::open(&dir.0).err().unwrap();
    assert_eq!(err, WorkspaceError::Damaged { backup: Some(newer.clone()) });
    assert!(take_lock(&dir.0).is_ok(), "the lock is let go");
    assert_eq!(std::fs::read(database_path(&dir.0)).unwrap(), damaged, "left as it is");

    assert!(matches!(restore(&dir.0, &newest.name, NOW), Err(WorkspaceError::Failed { .. })));
    assert_eq!(std::fs::read(database_path(&dir.0)).unwrap(), damaged);

    restore(&dir.0, &newer.name, NOW).unwrap();
    let workspace = OpenWorkspace::open(&dir.0).unwrap();
    assert_eq!(page_count(&workspace.conn), 205);
    assert_eq!(workspace.name().unwrap(), "Notes");
    workspace.close().unwrap();

    let aside = dir.0.join(APP_DIR).join("workspace-damaged-2026-12-22-120000.db");
    assert_eq!(std::fs::read(aside).unwrap(), damaged, "the damaged file is kept");
    assert!(backup_dir(&dir.0).join(&newer.name).is_file(), "the snapshot stays");
    assert!(backup_dir(&dir.0).join(&older.name).is_file());
    assert!(!dir.0.join(APP_DIR).join("workspace.db.tmp").exists());
}

#[test]
fn a_damaged_database_without_a_sound_snapshot_offers_none() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 200);
    crate::db::tests::damage_pages(&database_path(&dir.0));
    assert_eq!(OpenWorkspace::open(&dir.0).err(), Some(WorkspaceError::Damaged { backup: None }));
}

#[test]
fn restoring_keeps_the_damaged_files_log_aside() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 1);
    let snapshot = snapshot_at(&dir.0, NOW);
    let [_, wal, shm] = crate::db::database_files(&database_path(&dir.0));
    std::fs::write(&wal, b"log").unwrap();
    std::fs::write(&shm, b"shm").unwrap();

    restore(&dir.0, &snapshot.name, NOW).unwrap();
    assert!(!wal.exists() && !shm.exists());
    let app_dir = dir.0.join(APP_DIR);
    assert_eq!(std::fs::read(app_dir.join("workspace-damaged-2026-12-22-120000.db-wal")).unwrap(), b"log");
    assert_eq!(std::fs::read(app_dir.join("workspace-damaged-2026-12-22-120000.db-shm")).unwrap(), b"shm");
    let workspace = OpenWorkspace::open(&dir.0).unwrap();
    assert_eq!(page_count(&workspace.conn), 1);
}

#[test]
fn restore_refuses_an_open_workspace_and_names_that_arent_backups() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 1);
    let snapshot = snapshot_at(&dir.0, NOW);
    // The first opening indexes the pages for search, which changes the database.
    OpenWorkspace::open(&dir.0).unwrap().close().unwrap();
    let before = std::fs::read(database_path(&dir.0)).unwrap();

    let open = OpenWorkspace::open(&dir.0).unwrap();
    assert_eq!(restore(&dir.0, &snapshot.name, NOW), Err(WorkspaceError::Locked));
    open.close().unwrap();

    for name in ["../workspace.db", "workspace.db", "workspace-2026-12-21-120000.db"] {
        assert!(matches!(restore(&dir.0, name, NOW), Err(WorkspaceError::InvalidInput { .. })), "{name}");
    }
    assert_eq!(std::fs::read(database_path(&dir.0)).unwrap(), before);
}

// -----------------------------------------------------------------------------------------
// Backups on demand
// -----------------------------------------------------------------------------------------

#[test]
fn a_backup_on_demand_is_a_workspace_of_its_own_with_the_files() {
    let dir = TempDir::new();
    let root = dir.path("Notes");
    let parent = dir.path("Backups");
    std::fs::create_dir_all(&parent).unwrap();
    workspace_with_pages(&root, 2);
    for (path, text) in [
        ("media/images/a.webp", "image"),
        ("media/images/b.webp.tmp", "half"),
        ("themes/dark.json", "{}"),
        ("templates/t/meta.json", "{}"),
        ("drafts/page.md", "a folder of the user's"),
        ("README.txt", "readme"),
    ] {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }

    let workspace = OpenWorkspace::open(&root).unwrap();
    let folder = backup_folder(&workspace.root, &parent, "My: notes?", NOW).unwrap();
    assert_eq!(folder, parent.join("My_ notes_ backup 2026-12-22"));
    write_backup_database(&workspace.conn, &folder, &workspace.name().unwrap(), NOW).unwrap();
    copy_workspace_files(&workspace.root, &folder).unwrap();
    let second = backup_folder(&workspace.root, &parent, "My: notes?", NOW).unwrap();
    assert_eq!(second, parent.join("My_ notes_ backup 2026-12-22 2"));
    workspace.close().unwrap();

    let copy = OpenWorkspace::open(&folder).unwrap();
    assert_eq!(copy.name().unwrap(), "Notes (backup 2026-12-22)");
    assert_eq!(page_count(&copy.conn), 2);
    copy.close().unwrap();
    assert_eq!(std::fs::read_to_string(folder.join("media/images/a.webp")).unwrap(), "image");
    assert_eq!(std::fs::read_to_string(folder.join("themes/dark.json")).unwrap(), "{}");
    assert_eq!(std::fs::read_to_string(folder.join("templates/t/meta.json")).unwrap(), "{}");
    assert_eq!(std::fs::read_to_string(folder.join("README.txt")).unwrap(), "readme");
    assert!(!folder.join("media/images/b.webp.tmp").exists());
    assert!(!folder.join("drafts").exists());
    assert!(OpenWorkspace::open(&root).is_ok(), "the workspace is as it was");
}

#[test]
fn a_backup_never_goes_inside_the_workspace() {
    let dir = TempDir::new();
    workspace_with_pages(&dir.0, 1);
    let inside = dir.0.join("media");
    std::fs::create_dir_all(&inside).unwrap();
    for parent in [dir.0.clone(), inside.clone()] {
        assert!(matches!(backup_folder(&dir.0, &parent, "Notes", NOW), Err(WorkspaceError::InvalidInput { .. })));
    }
    assert_eq!(files_in(&inside), Vec::<String>::new());
    assert!(matches!(backup_folder(&dir.0, &dir.path("missing"), "Notes", NOW), Err(WorkspaceError::InvalidInput { .. })));
}

#[test]
fn a_file_name_is_made_safe() {
    assert_eq!(safe_file_name("Notes"), "Notes");
    assert_eq!(safe_file_name("a/b\\c<d>e|f"), "a_b_c_d_e_f");
    assert_eq!(safe_file_name(" trailing. "), "trailing");
    assert_eq!(safe_file_name("..."), "Workspace");
}
