// The open workspace: creating a workspace's database, opening and closing it, and its
// name. One workspace is open at a time. It holds the database connection and a lock that
// keeps other app instances (on this computer or, on a shared folder, another one) from
// opening it at the same time, which would have both overwrite each other's changes.
//
// The WebView passes the workspace's folder (the "root"). The files live in its .yane
// folder:
//   .yane/workspace.db    the database (see db/), whose presence makes a folder a workspace
//   .yane/workspace.lock  locked while the workspace is open. The file itself may stay
//                         behind: only the lock on it counts, and the OS drops that when
//                         the app ends, even when it crashes.
//   .yane/backups/        snapshots of the database (see backup.rs)
// The WebView never reaches into .yane (see grant_webview_access): Rust is the only one
// that writes the database.

use crate::backup::BackupInfo;
use crate::db::{self, DbError};
use crate::media::MEDIA_DIR;
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use std::fs::{File, TryLockError};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::scope::fs::Scope;

pub(crate) const APP_DIR: &str = ".yane";
const DATABASE_FILE: &str = "workspace.db";
const LOCK_FILE: &str = "workspace.lock";

// The folders at a workspace's root that hold its files: the media its pages show, and the
// user's own themes and templates.
pub(crate) const FILE_FOLDERS: [&str; 3] = [MEDIA_DIR, "themes", "templates"];

pub fn database_path(root: &Path) -> PathBuf {
    root.join(APP_DIR).join(DATABASE_FILE)
}

fn lock_path(root: &Path) -> PathBuf {
    root.join(APP_DIR).join(LOCK_FILE)
}

// Unix milliseconds, UTC: how the database stores times.
pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

// Why a workspace couldn't be created, opened or changed. Reaches the WebView as
// { code: "locked" }, { code: "too-new", found, supported }, { code: "failed", message }...
#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "code", rename_all = "kebab-case")]
pub enum WorkspaceError {
    // create: the folder already has a workspace database.
    AlreadyExists,
    // open: the folder has no workspace database, or the file isn't one.
    NotAWorkspace,
    // open: another app instance has the workspace open.
    Locked,
    // open: the workspace was saved by a newer version of the app.
    TooNew { found: u32, supported: u32 },
    // open: the workspace's database is damaged. `backup` is the newest snapshot that can
    // take its place (see backup.rs), if there is one.
    Damaged { backup: Option<BackupInfo> },
    // No workspace is open.
    NoneOpen,
    // The WebView asked for a folder it hasn't been given access to.
    NotAllowed,
    // The WebView sent something no workspace can hold: a page type that doesn't exist,
    // a malformed sort key, a uuid that's taken.
    InvalidInput { message: String },
    // Anything else: the files couldn't be read or written.
    Failed { message: String },
}

impl From<DbError> for WorkspaceError {
    fn from(err: DbError) -> Self {
        match err {
            DbError::AlreadyExists => WorkspaceError::AlreadyExists,
            DbError::Missing | DbError::NotAWorkspace => WorkspaceError::NotAWorkspace,
            DbError::TooNew { found, supported } => WorkspaceError::TooNew { found, supported },
            DbError::Damaged => WorkspaceError::Damaged { backup: None },
            other => WorkspaceError::Failed { message: other.to_string() },
        }
    }
}

impl From<rusqlite::Error> for WorkspaceError {
    fn from(err: rusqlite::Error) -> Self {
        WorkspaceError::Failed { message: err.to_string() }
    }
}

impl From<std::io::Error> for WorkspaceError {
    fn from(err: std::io::Error) -> Self {
        WorkspaceError::Failed { message: err.to_string() }
    }
}

// -----------------------------------------------------------------------------------------
// Creating
// -----------------------------------------------------------------------------------------

// Creates the database of a new workspace named `name` in `root`, which must exist. The
// workspace isn't opened: open() does that.
pub fn create(root: &Path, name: &str) -> Result<(), WorkspaceError> {
    std::fs::create_dir_all(root.join(APP_DIR))?;
    let conn = db::create(&database_path(root))?;
    let now = now_ms().to_string();
    conn.execute(
        "INSERT INTO workspace_meta (key, value) VALUES ('name', ?1), ('created_at', ?2)",
        [name, now.as_str()],
    )?;
    db::close(conn)?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Opening and closing
// -----------------------------------------------------------------------------------------

pub struct OpenWorkspace {
    pub root: PathBuf,
    pub conn: Connection,
    // Held, not read: the lock lasts as long as the file stays open.
    _lock: File,
}

// Takes the lock of the workspace in `root`, which lasts as long as the file returned
// stays open. Locked when another app instance holds it.
pub(crate) fn take_lock(root: &Path) -> Result<File, WorkspaceError> {
    let lock = File::options().read(true).write(true).create(true).truncate(false).open(lock_path(root))?;
    match lock.try_lock() {
        Ok(()) => Ok(lock),
        Err(TryLockError::WouldBlock) => Err(WorkspaceError::Locked),
        Err(TryLockError::Error(err)) => Err(err.into()),
    }
}

impl OpenWorkspace {
    // Opens the workspace in `root`: takes its lock, then opens its database (checking it
    // and bringing its schema up to date). A damaged database is refused, naming the
    // snapshot that can be restored. Once open, its pages are indexed for search if they
    // aren't yet, unused media are collected and a snapshot is made if one is due. Nothing
    // is left locked when it fails.
    pub fn open(root: &Path) -> Result<Self, WorkspaceError> {
        // Checked before the lock, so a folder that isn't a workspace gets no lock file.
        if !database_path(root).is_file() {
            return Err(WorkspaceError::NotAWorkspace);
        }

        let lock = take_lock(root)?;
        let conn = match db::open(&database_path(root)) {
            Ok(conn) => conn,
            Err(DbError::Damaged) => return Err(WorkspaceError::Damaged { backup: crate::backup::newest_sound_snapshot(root) }),
            Err(err) => return Err(err.into()),
        };
        crate::search::index_all_logged(&conn);
        let now = now_ms();
        crate::media::collect_logged(&conn, root, now);
        crate::backup::snapshot_logged(&conn, root, now);
        Ok(OpenWorkspace { root: root.to_path_buf(), conn, _lock: lock })
    }

    // The workspace's name. A database without one (written by hand, say) is named after
    // its folder.
    pub fn name(&self) -> Result<String, WorkspaceError> {
        let saved: Option<String> = self
            .conn
            .query_row("SELECT value FROM workspace_meta WHERE key = 'name'", [], |row| row.get(0))
            .optional()?;
        Ok(saved.unwrap_or_else(|| {
            self.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
        }))
    }

    pub fn rename(&self, name: &str) -> Result<(), WorkspaceError> {
        self.conn.execute(
            "INSERT INTO workspace_meta (key, value) VALUES ('name', ?1)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [name],
        )?;
        Ok(())
    }

    // Deletes the media nothing has used for a while, closes the database, then lets go of
    // the lock.
    pub fn close(self) -> Result<(), WorkspaceError> {
        crate::media::collect_logged(&self.conn, &self.root, now_ms());
        db::close(self.conn)?;
        Ok(())
    }
}

// -----------------------------------------------------------------------------------------
// The open workspace, shared by the commands
// -----------------------------------------------------------------------------------------

#[derive(Default)]
pub struct WorkspaceState(Mutex<Option<OpenWorkspace>>);

impl WorkspaceState {
    // Opens the workspace in `root` and makes it the open one, closing the one before.
    // Another workspace is opened before the current one is closed, so a failure leaves
    // the current one open. The same workspace is closed first, as its own lock would
    // otherwise keep it from opening again.
    pub fn open(&self, root: &Path) -> Result<String, WorkspaceError> {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());

        if current.as_ref().is_some_and(|open| open.root == root) {
            close_logged(current.take());
        }

        let opened = OpenWorkspace::open(root)?;
        let name = opened.name()?;
        close_logged(current.replace(opened));
        Ok(name)
    }

    pub fn close(&self) {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        close_logged(current.take());
    }

    // Runs `f` with the open workspace.
    pub fn with<T>(&self, f: impl FnOnce(&OpenWorkspace) -> Result<T, WorkspaceError>) -> Result<T, WorkspaceError> {
        let current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        f(current.as_ref().ok_or(WorkspaceError::NoneOpen)?)
    }
}

// Runs `f` with the open workspace on a thread for blocking work, so a command's
// database work never holds up the async runtime the window's other commands run on.
pub async fn with_open_workspace<T: Send + 'static>(
    app: tauri::AppHandle,
    f: impl FnOnce(&OpenWorkspace) -> Result<T, WorkspaceError> + Send + 'static,
) -> Result<T, WorkspaceError> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || app.state::<WorkspaceState>().with(f))
        .await
        .map_err(|err| WorkspaceError::Failed { message: err.to_string() })?
}

// Closing can only fail at the checkpoint, after which SQLite still has everything in its
// log and applies it on the next open. So a failure is only logged.
fn close_logged(workspace: Option<OpenWorkspace>) {
    if let Some(workspace) = workspace {
        let root = workspace.root.clone();
        if let Err(err) = workspace.close() {
            log::warn!("closing the workspace at {} didn't finish cleanly: {err:?}", root.display());
        }
    }
}

// -----------------------------------------------------------------------------------------
// What the WebView may reach
// -----------------------------------------------------------------------------------------

// Lets the WebView reach the workspace in `root` for this session, through the fs plugin
// (`fs`) and the asset protocol (`assets`):
//  - the root folder and the files right in it (README.txt; listing it when a workspace is
//    created there), but none of the folders beneath it;
//  - FILE_FOLDERS and everything in them, through the fs plugin; only media/ through the
//    asset protocol, which shows images, PDFs and the HTML block's files;
//  - never .yane: it's forbidden, which wins over any grant, also over the open dialog's,
//    which grants a picked folder with everything in it.
// Works before the folders exist. Grants only add up within a session: nothing is taken
// back when another workspace opens.
pub(crate) fn grant_webview_access(fs: &impl Grants, assets: &impl Grants, root: &Path) -> tauri::Result<()> {
    fs.allow_directory(root, false)?;
    for name in FILE_FOLDERS {
        fs.allow_directory(&root.join(name), true)?;
    }
    assets.allow_directory(&root.join(MEDIA_DIR), true)?;
    let app_dir = root.join(APP_DIR);
    fs.forbid_directory(&app_dir, true)?;
    assets.forbid_directory(&app_dir, true)
}

// The calls grant_webview_access makes on a scope, so its test can see them: Tauri's scopes
// need a running app.
pub(crate) trait Grants {
    fn allow_directory(&self, path: &Path, recursive: bool) -> tauri::Result<()>;
    fn forbid_directory(&self, path: &Path, recursive: bool) -> tauri::Result<()>;
}

impl Grants for Scope {
    fn allow_directory(&self, path: &Path, recursive: bool) -> tauri::Result<()> {
        Scope::allow_directory(self, path, recursive)
    }
    fn forbid_directory(&self, path: &Path, recursive: bool) -> tauri::Result<()> {
        Scope::forbid_directory(self, path, recursive)
    }
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

// The WebView may only name folders set_notes_root has granted it, as for every other
// command that takes a path.
pub(crate) fn allowed_root(app: &tauri::AppHandle, root: &str) -> Result<PathBuf, WorkspaceError> {
    use tauri_plugin_fs::FsExt;
    let path = PathBuf::from(root);
    if app.fs_scope().is_allowed(&path) {
        Ok(path)
    } else {
        Err(WorkspaceError::NotAllowed)
    }
}

// Whether the folder `root` holds a workspace: its database is there. Asked of Rust, as the
// WebView can't look into .yane. Any folder it can't name counts as none.
#[tauri::command]
pub async fn is_workspace(app: tauri::AppHandle, root: String) -> bool {
    allowed_root(&app, &root).is_ok_and(|root| database_path(&root).is_file())
}

#[derive(Serialize)]
pub struct OpenedWorkspace {
    name: String,
}

#[tauri::command]
pub async fn create_workspace(app: tauri::AppHandle, root: String, name: String) -> Result<(), WorkspaceError> {
    create(&allowed_root(&app, &root)?, &name)
}

#[tauri::command]
pub async fn open_workspace(
    app: tauri::AppHandle,
    state: tauri::State<'_, WorkspaceState>,
    root: String,
) -> Result<OpenedWorkspace, WorkspaceError> {
    let name = state.open(&allowed_root(&app, &root)?)?;
    Ok(OpenedWorkspace { name })
}

#[tauri::command]
pub async fn close_workspace(state: tauri::State<'_, WorkspaceState>) -> Result<(), WorkspaceError> {
    state.close();
    Ok(())
}

#[tauri::command]
pub async fn rename_workspace(state: tauri::State<'_, WorkspaceState>, name: String) -> Result<(), WorkspaceError> {
    state.with(|workspace| workspace.rename(&name))
}

// -----------------------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("yane-workspace-test-{}-{n}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    // The grants made on a scope: (path, recursive) allowed and forbidden.
    #[derive(Default)]
    struct Recorded {
        allowed: std::cell::RefCell<Vec<(PathBuf, bool)>>,
        forbidden: std::cell::RefCell<Vec<(PathBuf, bool)>>,
    }

    impl Grants for Recorded {
        fn allow_directory(&self, path: &Path, recursive: bool) -> tauri::Result<()> {
            self.allowed.borrow_mut().push((path.to_path_buf(), recursive));
            Ok(())
        }
        fn forbid_directory(&self, path: &Path, recursive: bool) -> tauri::Result<()> {
            self.forbidden.borrow_mut().push((path.to_path_buf(), recursive));
            Ok(())
        }
    }

    #[test]
    fn the_webview_reaches_the_workspace_files_but_never_its_database() {
        let root = Path::new("/documents/A");
        let (fs, assets) = (Recorded::default(), Recorded::default());
        grant_webview_access(&fs, &assets, root).unwrap();

        // The root without the folders in it, the file folders with everything in them.
        assert_eq!(
            *fs.allowed.borrow(),
            [
                (root.to_path_buf(), false),
                (root.join("media"), true),
                (root.join("themes"), true),
                (root.join("templates"), true),
            ]
        );
        // The asset protocol serves media files only.
        assert_eq!(*assets.allowed.borrow(), [(root.join("media"), true)]);
        // .yane is forbidden with everything in it, which wins over any grant: also over
        // the open dialog's, which grants a picked folder with everything in it.
        let app_dir = || (root.join(".yane"), true);
        assert_eq!(*fs.forbidden.borrow(), [app_dir()]);
        assert_eq!(*assets.forbidden.borrow(), [app_dir()]);
    }

    #[test]
    fn creates_and_opens_a_workspace_with_its_name() {
        let dir = TempDir::new();
        create(&dir.0, "My notes").unwrap();
        assert!(database_path(&dir.0).is_file());

        let workspace = OpenWorkspace::open(&dir.0).unwrap();
        assert_eq!(workspace.name().unwrap(), "My notes");
        let created: String = workspace
            .conn
            .query_row("SELECT value FROM workspace_meta WHERE key = 'created_at'", [], |row| row.get(0))
            .unwrap();
        assert!(created.parse::<i64>().unwrap() > 0);
    }

    #[test]
    fn create_refuses_a_folder_that_already_is_a_workspace() {
        let dir = TempDir::new();
        create(&dir.0, "First").unwrap();
        assert_eq!(create(&dir.0, "Second"), Err(WorkspaceError::AlreadyExists));
        assert_eq!(OpenWorkspace::open(&dir.0).unwrap().name().unwrap(), "First");
    }

    #[test]
    fn open_refuses_a_folder_without_a_database_and_leaves_no_files() {
        let dir = TempDir::new();
        std::fs::create_dir_all(dir.0.join(APP_DIR)).unwrap();

        assert!(matches!(OpenWorkspace::open(&dir.0), Err(WorkspaceError::NotAWorkspace)));
        assert!(!lock_path(&dir.0).exists());
    }

    #[test]
    fn a_workspace_can_only_be_open_once() {
        let dir = TempDir::new();
        create(&dir.0, "Notes").unwrap();

        let first = OpenWorkspace::open(&dir.0).unwrap();
        assert!(matches!(OpenWorkspace::open(&dir.0), Err(WorkspaceError::Locked)));

        first.close().unwrap();
        assert!(OpenWorkspace::open(&dir.0).is_ok(), "closing lets go of the lock");
    }

    #[test]
    fn a_lock_file_left_behind_doesnt_block_opening() {
        let dir = TempDir::new();
        create(&dir.0, "Notes").unwrap();
        drop(OpenWorkspace::open(&dir.0).unwrap()); // as if the app had crashed
        assert!(lock_path(&dir.0).exists());

        assert!(OpenWorkspace::open(&dir.0).is_ok());
    }

    #[test]
    fn renames_the_open_workspace() {
        let dir = TempDir::new();
        create(&dir.0, "Old").unwrap();
        let workspace = OpenWorkspace::open(&dir.0).unwrap();
        workspace.rename("New").unwrap();
        workspace.close().unwrap();

        assert_eq!(OpenWorkspace::open(&dir.0).unwrap().name().unwrap(), "New");
    }

    #[test]
    fn a_database_without_a_name_is_named_after_its_folder() {
        let dir = TempDir::new();
        create(&dir.0, "Notes").unwrap();
        let workspace = OpenWorkspace::open(&dir.0).unwrap();
        workspace.conn.execute("DELETE FROM workspace_meta WHERE key = 'name'", []).unwrap();

        let folder = dir.0.file_name().unwrap().to_string_lossy().into_owned();
        assert_eq!(workspace.name().unwrap(), folder);
    }

    #[test]
    fn open_reports_a_workspace_from_a_newer_version() {
        let dir = TempDir::new();
        create(&dir.0, "Notes").unwrap();
        {
            let conn = Connection::open(database_path(&dir.0)).unwrap();
            conn.pragma_update(None, "user_version", db::SCHEMA_VERSION + 1).unwrap();
        }

        assert!(matches!(OpenWorkspace::open(&dir.0), Err(WorkspaceError::TooNew { .. })));
        assert!(OpenWorkspace::open(&dir.0).is_err(), "still too new");
        // Nothing stayed locked: a newer app could open it.
        let lock = File::options().write(true).open(lock_path(&dir.0)).unwrap();
        assert!(lock.try_lock().is_ok());
    }

    // ---- the shared state ----

    #[test]
    fn switching_closes_the_workspace_before() {
        let (a, b) = (TempDir::new(), TempDir::new());
        create(&a.0, "A").unwrap();
        create(&b.0, "B").unwrap();
        let state = WorkspaceState::default();

        assert_eq!(state.open(&a.0).unwrap(), "A");
        assert_eq!(state.open(&b.0).unwrap(), "B");
        assert!(OpenWorkspace::open(&a.0).is_ok(), "A was closed");
        assert_eq!(state.with(|w| Ok(w.root.clone())).unwrap(), b.0);
    }

    #[test]
    fn a_failed_switch_keeps_the_open_workspace() {
        let (a, other) = (TempDir::new(), TempDir::new());
        create(&a.0, "A").unwrap();
        let state = WorkspaceState::default();
        state.open(&a.0).unwrap();

        assert_eq!(state.open(&other.0), Err(WorkspaceError::NotAWorkspace));
        assert_eq!(state.with(|w| w.name()).unwrap(), "A");
    }

    #[test]
    fn reopening_the_open_workspace_works() {
        let dir = TempDir::new();
        create(&dir.0, "Notes").unwrap();
        let state = WorkspaceState::default();
        state.open(&dir.0).unwrap();
        assert_eq!(state.open(&dir.0).unwrap(), "Notes");
    }

    #[test]
    fn nothing_can_be_changed_with_no_workspace_open() {
        let state = WorkspaceState::default();
        assert!(matches!(state.with(|w| w.rename("x")), Err(WorkspaceError::NoneOpen)));
        state.close(); // closing with none open is fine
    }

    #[test]
    fn errors_reach_the_webview_with_a_code() {
        let json = |err: WorkspaceError| serde_json::to_string(&err).unwrap();
        assert_eq!(json(WorkspaceError::Locked), r#"{"code":"locked"}"#);
        assert_eq!(json(WorkspaceError::TooNew { found: 3, supported: 1 }), r#"{"code":"too-new","found":3,"supported":1}"#);
        assert_eq!(json(WorkspaceError::Failed { message: "disk full".into() }), r#"{"code":"failed","message":"disk full"}"#);
        assert_eq!(json(WorkspaceError::NotAWorkspace), r#"{"code":"not-a-workspace"}"#);
        assert_eq!(json(WorkspaceError::Damaged { backup: None }), r#"{"code":"damaged","backup":null}"#);
        let backup = crate::backup::BackupInfo { name: "workspace-2026-12-22-120000.db".into(), created_at: 5 };
        assert_eq!(
            json(WorkspaceError::Damaged { backup: Some(backup) }),
            r#"{"code":"damaged","backup":{"name":"workspace-2026-12-22-120000.db","createdAt":5}}"#
        );
    }
}
