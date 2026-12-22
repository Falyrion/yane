// Backups of a workspace. Its database is one file that holds everything but the media
// files, so it is what needs backing up:
//
// - Snapshots: copies of the database in .yane/backups/, named by when they were made
//   (UTC), workspace-YYYY-MM-DD-HHMMSS.db. One is made when a workspace is opened and the
//   newest is a day old or more. The newest of each of the last 7 days that have one and of
//   each of the last 4 weeks are kept. Media files aren't copied: they're never changed in
//   place, and one that is deleted only goes after a grace period (see media.rs).
// - Restoring: when a workspace's database is damaged, the newest snapshot that is sound
//   takes its place. The damaged files are kept next to it, never deleted.
// - A backup on demand (Settings): a copy of the whole workspace in a folder the user picks,
//   which opens as a workspace of its own.

use crate::db::{self, DbError};
use crate::workspace::{database_path, take_lock, WorkspaceError, APP_DIR};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

pub const BACKUP_DIR: &str = "backups";

const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const KEEP_DAILY: usize = 7;
const KEEP_WEEKLY: usize = 4;

const SNAPSHOT_PREFIX: &str = "workspace-";
const SNAPSHOT_SUFFIX: &str = ".db";

// The folders and files at a workspace's root a backup on demand copies along with the
// database (notes/ only ever held exports).
const WORKSPACE_FOLDERS: [&str; 3] = ["media", "themes", "templates"];
const WORKSPACE_FILES: [&str; 1] = ["README.txt"];

// A snapshot, as the WebView is told about it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    // When it was made, Unix milliseconds.
    pub created_at: i64,
}

pub fn backup_dir(root: &Path) -> PathBuf {
    root.join(APP_DIR).join(BACKUP_DIR)
}

// -----------------------------------------------------------------------------------------
// Names
// -----------------------------------------------------------------------------------------

// Days since 1970-01-01 of a date, and back (Howard Hinnant's algorithms).
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let day_of_year = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z - era * 146_097;
    let year_of_era = (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let mp = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

// The UTC date of a time, YYYY-MM-DD.
pub fn date_of(ms: i64) -> String {
    let (year, month, day) = civil_from_days(ms.div_euclid(DAY_MS));
    format!("{year:04}-{month:02}-{day:02}")
}

// The UTC date and time of a time, YYYY-MM-DD-HHMMSS: sorts as it reads, and has no
// character a file name can't hold.
fn stamp(ms: i64) -> String {
    let seconds = ms.div_euclid(1000).rem_euclid(24 * 60 * 60);
    format!("{}-{:02}{:02}{:02}", date_of(ms), seconds / 3600, seconds / 60 % 60, seconds % 60)
}

fn parse_stamp(text: &str) -> Option<i64> {
    let bytes = text.as_bytes();
    if bytes.len() != 17 || [4, 7, 10].iter().any(|&i| bytes[i] != b'-') {
        return None;
    }
    let number = |range: std::ops::Range<usize>| -> Option<i64> {
        let part = text.get(range)?;
        part.bytes().all(|b| b.is_ascii_digit()).then(|| part.parse().ok())?
    };
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let (hour, minute, second) = (number(11..13)?, number(13..15)?, number(15..17)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let days = days_from_civil(year, month, day);
    // A day past the month's end (02-30) would land in the next month.
    if civil_from_days(days) != (year, month, day) {
        return None;
    }
    Some(days * DAY_MS + (hour * 3600 + minute * 60 + second) * 1000)
}

fn snapshot_name(ms: i64) -> String {
    format!("{SNAPSHOT_PREFIX}{}{SNAPSHOT_SUFFIX}", stamp(ms))
}

// When the snapshot of this name was made. None for any other name, so other files in the
// folder are never taken for snapshots, nor deleted.
fn parse_snapshot_name(name: &str) -> Option<i64> {
    parse_stamp(name.strip_prefix(SNAPSHOT_PREFIX)?.strip_suffix(SNAPSHOT_SUFFIX)?)
}

// -----------------------------------------------------------------------------------------
// Snapshots
// -----------------------------------------------------------------------------------------

// The workspace's snapshots, newest first. Empty when the folder can't be read.
pub fn list_snapshots(root: &Path) -> Vec<BackupInfo> {
    let Ok(entries) = std::fs::read_dir(backup_dir(root)) else { return Vec::new() };
    let mut snapshots: Vec<BackupInfo> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let created_at = parse_snapshot_name(&name)?;
            Some(BackupInfo { name, created_at })
        })
        .collect();
    snapshots.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| b.name.cmp(&a.name)));
    snapshots
}

// Makes a snapshot of the database `conn` has open when the newest is a day old or more,
// then thins them out. Returns the new one. The copy is written under a temp name and
// renamed, so one cut short is never taken for a snapshot.
pub fn snapshot_if_due(conn: &rusqlite::Connection, root: &Path, now: i64) -> Result<Option<BackupInfo>, WorkspaceError> {
    let snapshots = list_snapshots(root);
    // One from the future (the clock went back) doesn't count as recent.
    if snapshots.first().is_some_and(|newest| (0..DAY_MS).contains(&(now - newest.created_at))) {
        return Ok(None);
    }

    let dir = backup_dir(root);
    std::fs::create_dir_all(&dir)?;
    let name = snapshot_name(now);
    let path = dir.join(&name);
    if path.exists() {
        return Ok(None);
    }
    let temp = dir.join(format!("{name}.tmp"));
    let _ = std::fs::remove_file(&temp);
    if let Err(err) = db::write_copy(conn, &temp) {
        let _ = std::fs::remove_file(&temp);
        return Err(err.into());
    }
    std::fs::rename(&temp, &path)?;

    rotate(root);
    Ok(Some(BackupInfo { name, created_at: now }))
}

// The snapshots to keep: the newest of each of the last KEEP_DAILY days with one, and of
// each of the last KEEP_WEEKLY weeks (Monday to Sunday, UTC). `snapshots` is newest first.
fn to_keep(snapshots: &[BackupInfo]) -> HashSet<&str> {
    let mut keep = HashSet::new();
    let mut keep_newest_per = |period: &dyn Fn(i64) -> i64, limit: usize| {
        let mut seen = Vec::new();
        for snapshot in snapshots {
            let key = period(snapshot.created_at);
            if seen.len() < limit && !seen.contains(&key) {
                seen.push(key);
                keep.insert(snapshot.name.as_str());
            }
        }
    };
    keep_newest_per(&|ms| ms.div_euclid(DAY_MS), KEEP_DAILY);
    // 1970-01-01 was a Thursday: three days on, weeks start on a Monday.
    keep_newest_per(&|ms| (ms.div_euclid(DAY_MS) + 3).div_euclid(7), KEEP_WEEKLY);
    keep
}

// Deletes the snapshots to_keep leaves out. Returns their names. One that can't be deleted
// is only logged.
pub fn rotate(root: &Path) -> Vec<String> {
    let snapshots = list_snapshots(root);
    let keep = to_keep(&snapshots);
    let mut removed = Vec::new();
    for snapshot in &snapshots {
        if keep.contains(snapshot.name.as_str()) {
            continue;
        }
        match std::fs::remove_file(backup_dir(root).join(&snapshot.name)) {
            Ok(()) => removed.push(snapshot.name.clone()),
            Err(err) => log::warn!("couldn't delete the old backup {}: {err}", snapshot.name),
        }
    }
    removed
}

// snapshot_if_due for opening a workspace, which a failed snapshot never stops: it's only
// logged, and tried again on the next open.
pub fn snapshot_logged(conn: &rusqlite::Connection, root: &Path, now: i64) {
    match snapshot_if_due(conn, root, now) {
        Ok(Some(snapshot)) => log::info!("backed up the workspace at {} as {}", root.display(), snapshot.name),
        Ok(None) => {}
        Err(err) => log::warn!("couldn't back up the workspace at {}: {err:?}", root.display()),
    }
}

// The newest snapshot that is sound, to offer when the database is damaged.
pub fn newest_sound_snapshot(root: &Path) -> Option<BackupInfo> {
    list_snapshots(root).into_iter().find(|snapshot| match db::check(&backup_dir(root).join(&snapshot.name)) {
        Ok(()) => true,
        Err(err) => {
            log::warn!("the backup {} can't be restored: {err}", snapshot.name);
            false
        }
    })
}

// -----------------------------------------------------------------------------------------
// Restoring
// -----------------------------------------------------------------------------------------

// Puts the snapshot `name` in place of the workspace's database. The workspace must not be
// open anywhere: its lock is held meanwhile. The snapshot is checked first. The database and
// its -wal and -shm files are moved aside, as .yane/workspace-damaged-<time>.db (and -wal,
// -shm), never deleted, and the log of the damaged file can't be applied to the restored
// one. The snapshot is copied under a temp name and renamed into place, so the workspace
// never has half a database. The snapshot stays where it is.
pub fn restore(root: &Path, name: &str, now: i64) -> Result<(), WorkspaceError> {
    let invalid = |message: String| WorkspaceError::InvalidInput { message };
    if parse_snapshot_name(name).is_none() {
        return Err(invalid(format!("{name} isn't the name of a backup")));
    }
    let snapshot = backup_dir(root).join(name);
    if !snapshot.is_file() {
        return Err(invalid(format!("there is no backup {name}")));
    }

    let _lock = take_lock(root)?;
    db::check(&snapshot).map_err(|err| match err {
        DbError::Damaged => WorkspaceError::Failed { message: format!("the backup {name} is damaged as well") },
        other => other.into(),
    })?;

    let database = database_path(root);
    let aside = root.join(APP_DIR).join(format!("workspace-damaged-{}.db", stamp(now)));
    for (from, to) in db::database_files(&database).iter().zip(db::database_files(&aside).iter()) {
        if from.exists() {
            std::fs::rename(from, to)?;
        }
    }

    let temp = root.join(APP_DIR).join("workspace.db.tmp");
    let copied = std::fs::copy(&snapshot, &temp).and_then(|_| std::fs::rename(&temp, &database));
    if let Err(err) = copied {
        let _ = std::fs::remove_file(&temp);
        return Err(err.into());
    }
    Ok(())
}

// -----------------------------------------------------------------------------------------
// Backups on demand
// -----------------------------------------------------------------------------------------

// A file name made of `name`, without the characters Windows refuses.
fn safe_file_name(name: &str) -> String {
    let safe: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    let trimmed = safe.trim().trim_end_matches('.').trim();
    if trimmed.is_empty() { "Workspace".to_string() } else { trimmed.to_string() }
}

// Makes the folder for a backup of the workspace `name` in `parent`, "<name> backup
// <date>", with a number added when that's taken, and its .yane folder. Refuses a parent
// inside the workspace `root`, which a copy of the workspace's folders would copy into
// itself.
pub fn backup_folder(root: &Path, parent: &Path, name: &str, now: i64) -> Result<PathBuf, WorkspaceError> {
    let parent_real = std::fs::canonicalize(parent).map_err(|err| WorkspaceError::InvalidInput { message: format!("{}: {err}", parent.display()) })?;
    let root_real = std::fs::canonicalize(root)?;
    if parent_real.starts_with(&root_real) {
        return Err(WorkspaceError::InvalidInput { message: "a backup can't go inside the workspace it backs up".into() });
    }

    let base = format!("{} backup {}", safe_file_name(name), date_of(now));
    for n in 1.. {
        let folder = parent.join(if n == 1 { base.clone() } else { format!("{base} {n}") });
        match std::fs::create_dir(&folder) {
            Ok(()) => {
                std::fs::create_dir(folder.join(APP_DIR))?;
                return Ok(folder);
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err.into()),
        }
    }
    unreachable!("the loop only ends by returning")
}

// Writes the database `conn` has open as the database of the backup in `folder` (see
// backup_folder), named "<name> (backup <date>)" so the two can be told apart in the app.
pub fn write_backup_database(conn: &rusqlite::Connection, folder: &Path, name: &str, now: i64) -> Result<(), WorkspaceError> {
    let target = database_path(folder);
    db::write_copy(conn, &target)?;
    let copy = db::open(&target)?;
    copy.execute(
        "INSERT INTO workspace_meta (key, value) VALUES ('name', ?1)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [format!("{name} (backup {})", date_of(now))],
    )?;
    db::close(copy)?;
    Ok(())
}

// Copies the workspace's own folders and files (WORKSPACE_FOLDERS, WORKSPACE_FILES) from
// `root` into the backup `folder`. Temp files are left out, and so is a file deleted while
// the copy runs (an unused media file collected meanwhile, say).
pub fn copy_workspace_files(root: &Path, folder: &Path) -> Result<(), WorkspaceError> {
    for name in WORKSPACE_FOLDERS {
        let source = root.join(name);
        if source.is_dir() {
            copy_dir(&source, &folder.join(name))?;
        }
    }
    for name in WORKSPACE_FILES {
        let source = root.join(name);
        if source.is_file() {
            copy_file(&source, &folder.join(name))?;
        }
    }
    Ok(())
}

fn copy_dir(source: &Path, target: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(target)?;
    for entry in std::fs::read_dir(source)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let to = target.join(entry.file_name());
        if kind.is_dir() {
            copy_dir(&entry.path(), &to)?;
        } else if kind.is_file() && !entry.file_name().to_string_lossy().ends_with(".tmp") {
            copy_file(&entry.path(), &to)?;
        }
    }
    Ok(())
}

fn copy_file(source: &Path, target: &Path) -> std::io::Result<()> {
    match std::fs::copy(source, target) {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound && !source.exists() => Ok(()),
        other => other.map(|_| ()),
    }
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

pub mod commands {
    use super::*;
    use crate::workspace::{allowed_root, now_ms, with_open_workspace};

    // Restores the snapshot `backup` of the workspace in `root`, which isn't open (it's the
    // damaged one the WebView was told about). The WebView opens it afterwards as usual.
    #[tauri::command]
    pub async fn restore_backup(app: tauri::AppHandle, root: String, backup: String) -> Result<(), WorkspaceError> {
        let root = allowed_root(&app, &root)?;
        tauri::async_runtime::spawn_blocking(move || restore(&root, &backup, now_ms()))
            .await
            .map_err(|err| WorkspaceError::Failed { message: err.to_string() })?
    }

    // Backs up the open workspace into a new folder in `parent`, a folder the user picked,
    // and returns that folder's path. With `with_files`, its media files, themes, templates
    // and README come along, copied after the database is, so the database isn't held up
    // by a large copy.
    #[tauri::command]
    pub async fn backup_workspace(app: tauri::AppHandle, parent: String, with_files: bool) -> Result<String, WorkspaceError> {
        let parent = allowed_root(&app, &parent)?;
        let (root, folder) = with_open_workspace(app, move |w| {
            let now = now_ms();
            let name = w.name()?;
            let folder = backup_folder(&w.root, &parent, &name, now)?;
            if let Err(err) = write_backup_database(&w.conn, &folder, &name, now) {
                let _ = std::fs::remove_dir_all(&folder);
                return Err(err);
            }
            Ok((w.root.clone(), folder))
        })
        .await?;
        if with_files {
            let target = folder.clone();
            tauri::async_runtime::spawn_blocking(move || copy_workspace_files(&root, &target))
                .await
                .map_err(|err| WorkspaceError::Failed { message: err.to_string() })??;
        }
        Ok(folder.to_string_lossy().into_owned())
    }
}

#[cfg(test)]
mod tests;
