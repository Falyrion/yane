// The workspace database: creating, opening, migrating and closing it.
//
// A workspace has one SQLite file, <root>/.yane/workspace.db, holding its pages, their
// content and everything else the app keeps about them. Media files stay outside it.
// Only Rust reads and writes it; the WebView goes through commands. This module only
// knows about the file and its schema: which workspace is open, and the commands, are
// built on top of it.
//
// The schema is a list of migrations (migrations/NNN_*.sql). A database's `user_version`
// says how many of them it has had, so opening one runs the ones it's missing, in order,
// each in its own transaction. A migration is never changed once it has shipped: a change
// to the schema is a new one at the end of MIGRATIONS.

#[cfg(test)]
pub(crate) mod tests;

use rusqlite::{Connection, ErrorCode, OpenFlags, TransactionBehavior};
use std::fmt;
use std::path::{Path, PathBuf};
use std::time::Duration;

// Marks a SQLite file as a yane workspace (`PRAGMA application_id`), so a database of
// another app is never taken for one and changed. The bytes spell 'YANE'.
pub const APPLICATION_ID: i32 = 0x5941_4E45;

// Every migration, in order. Migration N (counting from 1) brings a database from
// `user_version` N - 1 to N.
const MIGRATIONS: &[&str] = &[include_str!("migrations/001_initial.sql"), include_str!("migrations/002_search.sql")];

// The schema version this build creates and understands.
pub const SCHEMA_VERSION: u32 = MIGRATIONS.len() as u32;

// How long a statement waits for a lock held by another connection before it fails. Only
// the app's own connection should ever be open, so a wait means something else has the
// file (a backup tool, say).
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug)]
pub enum DbError {
    // create: there is already a file at the path.
    AlreadyExists,
    // open: there is no file at the path.
    Missing,
    // open: the file is a SQLite database of another app.
    NotAWorkspace,
    // open, check: the file is damaged: SQLite can't read it as a database, or its
    // integrity check finds errors.
    Damaged,
    // open: the database was written by a newer version of the app.
    TooNew { found: u32, supported: u32 },
    // A migration left rows pointing at rows that don't exist.
    BrokenReferences,
    Sqlite(rusqlite::Error),
}

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DbError::AlreadyExists => write!(f, "a workspace database already exists there"),
            DbError::Missing => write!(f, "the workspace database is missing"),
            DbError::NotAWorkspace => write!(f, "the file isn't a workspace database"),
            DbError::Damaged => write!(f, "the workspace database is damaged"),
            DbError::TooNew { found, supported } => write!(
                f,
                "the workspace was saved by a newer version of the app (schema {found}, this version reads up to {supported})"
            ),
            DbError::BrokenReferences => write!(f, "updating the workspace left broken references"),
            DbError::Sqlite(err) => write!(f, "{err}"),
        }
    }
}

impl std::error::Error for DbError {}

impl From<rusqlite::Error> for DbError {
    fn from(err: rusqlite::Error) -> Self {
        DbError::Sqlite(err)
    }
}

// -----------------------------------------------------------------------------------------
// Creating, opening and closing
// -----------------------------------------------------------------------------------------

// Creates a new workspace database at `path` with the current schema and opens it. The
// folder must exist. Refuses a path where a file already is. When it fails, it leaves no
// file behind.
pub fn create(path: &Path) -> Result<Connection, DbError> {
    if path.exists() {
        return Err(DbError::AlreadyExists);
    }

    let result = (|| {
        let mut conn = Connection::open(path)?;
        configure(&conn)?;
        conn.pragma_update(None, "application_id", APPLICATION_ID)?;
        migrate(&mut conn)?;
        Ok(conn)
    })();

    if result.is_err() {
        remove_database_files(path);
    }
    result
}

// Opens the workspace database at `path`, bringing its schema up to date. Checks that the
// file is one, and that it isn't damaged, before changing anything in it: a file of another
// app, of a newer version of this one, or a damaged one, is refused as it is.
pub fn open(path: &Path) -> Result<Connection, DbError> {
    if !path.is_file() {
        return Err(DbError::Missing);
    }

    // Without SQLITE_OPEN_CREATE, so a file deleted in the meantime isn't made anew.
    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let mut conn = Connection::open_with_flags(path, flags)?;
    verify(&conn)?;
    configure(&conn)?;
    migrate(&mut conn)?;
    Ok(conn)
}

// Whether the file at `path` is a workspace database this build can open and isn't
// damaged, without changing anything in it: meant for copies made by write_copy, which are
// in rollback mode. (A database in WAL mode gets its -wal and -shm files from this.)
pub fn check(path: &Path) -> Result<(), DbError> {
    if !path.is_file() {
        return Err(DbError::Missing);
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags)?;
    verify(&conn)
}

// The checks before a database is used: it's a workspace database, of a version this build
// understands, and SQLite's integrity check finds nothing. The check is `quick_check`,
// which reads every page but skips comparing indexes with their tables: a damaged file is
// found, in a fraction of the time `integrity_check` takes.
//
// The schema table is checked by itself too, for the list of free pages. SQLite may leave
// that out of the whole check when the database has a virtual table, as the search index is:
// it takes the table's missing root page for a sign that it checks only some tables.
fn verify(conn: &Connection) -> Result<(), DbError> {
    // Reading the header is the first access, which is where SQLite notices a file that
    // isn't a database at all.
    let application_id: i32 = conn.pragma_query_value(None, "application_id", |row| row.get(0)).map_err(damaged)?;
    if application_id != APPLICATION_ID {
        return Err(DbError::NotAWorkspace);
    }

    let found = user_version(conn)?;
    if found > SCHEMA_VERSION {
        return Err(DbError::TooNew { found, supported: SCHEMA_VERSION });
    }

    // One row saying "ok", or a row per problem found.
    let mut problems = Vec::new();
    for check in ["PRAGMA quick_check", "PRAGMA quick_check(sqlite_schema)"] {
        let mut stmt = conn.prepare(check).map_err(damaged)?;
        let mut rows = stmt.query([]).map_err(damaged)?;
        while let Some(row) = rows.next().map_err(damaged)? {
            let line: String = row.get(0)?;
            if line != "ok" {
                problems.push(line);
            }
        }
    }
    if !problems.is_empty() {
        log::warn!("the workspace database is damaged: {}", problems.join("; "));
        return Err(DbError::Damaged);
    }
    Ok(())
}

// SQLite's errors for a file it can't read as a database become Damaged.
fn damaged(err: rusqlite::Error) -> DbError {
    match &err {
        rusqlite::Error::SqliteFailure(e, _) if matches!(e.code, ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt) => {
            DbError::Damaged
        }
        _ => DbError::Sqlite(err),
    }
}

// Writes a consistent copy of the database `conn` has open to `target`, which must not
// exist yet, while it stays in use (`VACUUM INTO`, which also leaves out free pages).
// SQLite writes the copy in rollback mode, so it's one self-contained file that check can
// read without leaving files next to it; opening it as a workspace turns WAL on again.
pub fn write_copy(conn: &Connection, target: &Path) -> Result<(), DbError> {
    let target_text = target.to_str().ok_or_else(|| DbError::Sqlite(rusqlite::Error::InvalidPath(target.to_path_buf())))?;
    conn.execute("VACUUM INTO ?1", [target_text])?;
    Ok(())
}

// Closes the database, first moving everything in the write-ahead log into the database
// file and emptying the log. A closed workspace is then a single self-contained file that
// is safe to copy. If the checkpoint can't finish (another connection is reading), the log
// stays and SQLite applies it the next time the file is opened: nothing is lost.
pub fn close(conn: Connection) -> Result<(), DbError> {
    conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
    conn.close().map_err(|(_, err)| DbError::Sqlite(err))
}

// The settings every connection needs, set each time a database is opened. Only
// `journal_mode` is stored in the file; the others last as long as the connection.
fn configure(conn: &Connection) -> Result<(), DbError> {
    conn.busy_timeout(BUSY_TIMEOUT)?;

    // Off by default in SQLite (the bundled build turns it on, but that's a build detail).
    // The schema relies on it: deleting a page deletes its subtree, content and links.
    conn.pragma_update(None, "foreign_keys", true)?;

    // Readers don't block the writer and a crash can't damage the file. Asked with a query,
    // as the pragma answers with the mode it ended up in.
    let mode: String = conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    if !mode.eq_ignore_ascii_case("wal") {
        // Some file systems (network drives) can't do WAL. SQLite then keeps its rollback
        // journal, which is slower but just as safe for a single connection.
        log::warn!("workspace database runs in journal mode '{mode}' instead of WAL");
    }

    // With WAL, NORMAL can lose the last transactions on a power cut, but never damages the
    // file. FULL would sync on every save.
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Migrations
// -----------------------------------------------------------------------------------------

// Runs the migrations the database is missing, each in its own transaction together with
// raising `user_version`, so a failed one leaves the database at the version before it.
//
// After each one, `foreign_key_check` must find nothing. SQLite doesn't check references
// that a migration's own table rebuilds may break. A future migration that rebuilds a table
// has to turn `foreign_keys` off around it, which can't be done inside a transaction: it
// will need its own handling here.
fn migrate(conn: &mut Connection) -> Result<(), DbError> {
    run_migrations(conn, MIGRATIONS)
}

// migrate with a given list, so the tests can run migrations that fail.
fn run_migrations(conn: &mut Connection, migrations: &[&str]) -> Result<(), DbError> {
    let supported = migrations.len() as u32;
    let found = user_version(conn)?;
    if found > supported {
        return Err(DbError::TooNew { found, supported });
    }

    for (index, sql) in migrations.iter().enumerate().skip(found as usize) {
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(sql)?;
        if tx.prepare("PRAGMA foreign_key_check")?.exists([])? {
            return Err(DbError::BrokenReferences);
        }
        tx.pragma_update(None, "user_version", index as u32 + 1)?;
        tx.commit()?;
    }
    Ok(())
}

fn user_version(conn: &Connection) -> Result<u32, DbError> {
    Ok(conn.pragma_query_value(None, "user_version", |row| row.get(0))?)
}

// -----------------------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------------------

// The database file and the two files SQLite keeps next to it in WAL mode.
pub(crate) fn database_files(path: &Path) -> [PathBuf; 3] {
    let with_suffix = |suffix: &str| {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        PathBuf::from(name)
    };
    [path.to_path_buf(), with_suffix("-wal"), with_suffix("-shm")]
}

// Best-effort: deletes a database that create couldn't finish.
fn remove_database_files(path: &Path) {
    for file in database_files(path) {
        let _ = std::fs::remove_file(file);
    }
}

// A fresh in-memory database with the current schema, for the tests of the modules built
// on this one.
#[cfg(test)]
pub(crate) fn open_in_memory() -> Connection {
    let mut conn = Connection::open_in_memory().expect("open an in-memory database");
    configure(&conn).expect("configure the in-memory database");
    conn.pragma_update(None, "application_id", APPLICATION_ID).unwrap();
    migrate(&mut conn).expect("migrate the in-memory database");
    conn
}
