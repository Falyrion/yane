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

// Nothing outside the tests calls this yet: the workspace commands will.
#![allow(dead_code)]

#[cfg(test)]
mod tests;

use rusqlite::{Connection, ErrorCode, OpenFlags, TransactionBehavior};
use std::fmt;
use std::path::{Path, PathBuf};
use std::time::Duration;

// Marks a SQLite file as a yane workspace (`PRAGMA application_id`), so a database of
// another app is never taken for one and changed. The bytes spell 'YANE'.
pub const APPLICATION_ID: i32 = 0x5941_4E45;

// Every migration, in order. Migration N (counting from 1) brings a database from
// `user_version` N - 1 to N.
const MIGRATIONS: &[&str] = &[include_str!("migrations/001_initial.sql")];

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
    // open: the file isn't a SQLite database, or is one of another app.
    NotAWorkspace,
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
// file is one before changing anything in it: a file of another app, or of a newer version
// of this one, is refused as it is.
pub fn open(path: &Path) -> Result<Connection, DbError> {
    if !path.is_file() {
        return Err(DbError::Missing);
    }

    // Without SQLITE_OPEN_CREATE, so a file deleted in the meantime isn't made anew.
    let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let mut conn = Connection::open_with_flags(path, flags)?;

    // Reading the header is the first access, which is where SQLite notices a file that
    // isn't a database at all.
    let application_id: i32 = match conn.pragma_query_value(None, "application_id", |row| row.get(0)) {
        Ok(id) => id,
        Err(err) if is_not_a_database(&err) => return Err(DbError::NotAWorkspace),
        Err(err) => return Err(err.into()),
    };
    if application_id != APPLICATION_ID {
        return Err(DbError::NotAWorkspace);
    }

    let found = user_version(&conn)?;
    if found > SCHEMA_VERSION {
        return Err(DbError::TooNew { found, supported: SCHEMA_VERSION });
    }

    configure(&conn)?;
    migrate(&mut conn)?;
    Ok(conn)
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

fn is_not_a_database(err: &rusqlite::Error) -> bool {
    matches!(err, rusqlite::Error::SqliteFailure(e, _) if e.code == ErrorCode::NotADatabase)
}

// The database file and the two files SQLite keeps next to it in WAL mode.
fn database_files(path: &Path) -> [PathBuf; 3] {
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
