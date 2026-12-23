// Whether a folder is a risky place for a workspace: inside a folder a cloud service syncs
// (OneDrive, Dropbox, Google Drive, iCloud Drive...) or on a network drive.
//
// The workspace's database is one SQLite file plus, while it's open, a log next to it
// (workspace.db-wal and -shm). A sync client copies these files one by one, whenever it
// likes, so another computer can get a database that doesn't match its log, or two
// computers can each change their copy and one loses its changes. Network file systems
// often don't honour the locks SQLite and the workspace lock rely on. Both can damage a
// workspace, so the app warns. It doesn't refuse: copying or moving a closed workspace is
// fine, and the user may know better.
//
// Only a guess: cloud folders are recognised by their usual names and places, network
// drives by asking the OS. A miss only means no warning.

use serde::Serialize;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum LocationRisk {
    // Inside a folder `service` syncs.
    Cloud { service: String },
    // On a network drive or share.
    Network,
}

pub fn location_risk(path: &Path) -> Option<LocationRisk> {
    if let Some(service) = cloud_service(path, &synced_folders_from_env()) {
        return Some(LocationRisk::Cloud { service });
    }
    if is_network(path) {
        return Some(LocationRisk::Network);
    }
    None
}

// -----------------------------------------------------------------------------------------
// Cloud folders
// -----------------------------------------------------------------------------------------

// Folders a sync client named in an environment variable, with its service. On Windows
// OneDrive sets these, and its folder may have any name.
fn synced_folders_from_env() -> Vec<(PathBuf, &'static str)> {
    ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]
        .iter()
        .filter_map(std::env::var_os)
        .filter(|value| !value.is_empty())
        .map(|value| (PathBuf::from(value), "OneDrive"))
        .collect()
}

// The comparable form of a path component: case is ignored, as on Windows and macOS.
fn folded(component: &Component) -> String {
    component.as_os_str().to_string_lossy().to_lowercase()
}

fn components(path: &Path) -> Vec<String> {
    path.components().map(|c| folded(&c)).collect()
}

// The cloud service that syncs `path`, from `synced` (folders sync clients announced) and
// the folder names the common clients use.
fn cloud_service(path: &Path, synced: &[(PathBuf, &'static str)]) -> Option<String> {
    let parts = components(path);

    for (folder, service) in synced {
        let folder = components(folder);
        if !folder.is_empty() && parts.starts_with(&folder) {
            return Some((*service).to_string());
        }
    }

    for (i, part) in parts.iter().enumerate() {
        // macOS: every File Provider client (OneDrive, Google Drive, Dropbox, Box...) lives
        // in ~/Library/CloudStorage/<Service>-<account>, iCloud Drive in
        // ~/Library/Mobile Documents.
        if part == "library" {
            match parts.get(i + 1).map(String::as_str) {
                Some("cloudstorage") => {
                    if let Some(folder) = parts.get(i + 2) {
                        return Some(cloud_storage_service(folder));
                    }
                }
                Some("mobile documents") => return Some("iCloud Drive".into()),
                _ => {}
            }
        }

        let service = match part.as_str() {
            p if p == "onedrive" || p.starts_with("onedrive - ") => "OneDrive",
            p if p == "dropbox" || p.starts_with("dropbox (") => "Dropbox",
            "google drive" | "googledrive" | "my drive" | "meine ablage" => "Google Drive",
            "icloud drive" | "iclouddrive" | "com~apple~clouddocs" => "iCloud Drive",
            "nextcloud" => "Nextcloud",
            "owncloud" => "ownCloud",
            "pcloud drive" => "pCloud",
            "proton drive" => "Proton Drive",
            "box sync" => "Box",
            _ => continue,
        };
        return Some(service.into());
    }
    None
}

// The service of a folder in ~/Library/CloudStorage, named <Service>-<account> (or just
// <Service>): its name before the first dash, spelled as the user knows it.
fn cloud_storage_service(folder: &str) -> String {
    let name = folder.split('-').next().unwrap_or(folder);
    match name {
        "onedrive" => "OneDrive".into(),
        "googledrive" => "Google Drive".into(),
        "dropbox" => "Dropbox".into(),
        "box" => "Box".into(),
        "icloud" | "iclouddrive" => "iCloud Drive".into(),
        // An unknown service: its name, lowercased by now, with a capital first letter.
        other => {
            let mut chars = other.chars();
            chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
        }
    }
}

// -----------------------------------------------------------------------------------------
// Network drives
// -----------------------------------------------------------------------------------------

// The nearest folder of `path` that exists: a new workspace's folder doesn't yet.
#[cfg(not(windows))]
fn existing_ancestor(path: &Path) -> Option<&Path> {
    path.ancestors().find(|p| p.exists())
}

#[cfg(windows)]
fn is_network(path: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use std::path::Prefix;
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;

    const DRIVE_REMOTE: u32 = 4;

    match path.components().next() {
        // \\server\share\...
        Some(Component::Prefix(prefix)) => match prefix.kind() {
            Prefix::UNC(..) | Prefix::VerbatimUNC(..) => true,
            Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => {
                // A drive letter mapped to a share.
                let root: Vec<u16> = std::ffi::OsStr::new(&format!("{}:\\", letter as char))
                    .encode_wide()
                    .chain(std::iter::once(0))
                    .collect();
                // SAFETY: `root` is a NUL-terminated UTF-16 string that outlives the call.
                unsafe { GetDriveTypeW(root.as_ptr()) == DRIVE_REMOTE }
            }
            _ => false,
        },
        _ => false,
    }
}

// File system types that live on another computer.
#[cfg(any(target_os = "linux", target_os = "macos", test))]
fn is_network_fs_type(fs_type: &str) -> bool {
    let fs_type = fs_type.strip_prefix("fuse.").unwrap_or(fs_type);
    matches!(
        fs_type,
        "nfs" | "nfs4" | "cifs" | "smb3" | "smbfs" | "afpfs" | "webdav" | "davfs" | "sshfs"
            | "ftp" | "9p" | "afs" | "ceph" | "glusterfs" | "rclone"
    )
}

// The file system type of the mount `path` is on, from the text of /proc/self/mounts:
// the mount with the longest mount point that holds `path`.
#[cfg(any(target_os = "linux", test))]
fn mount_fs_type<'a>(mounts: &'a str, path: &Path) -> Option<&'a str> {
    mounts
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let _device = fields.next()?;
            // Spaces in mount points are written as \040.
            let mount_point = fields.next()?.replace("\\040", " ");
            let fs_type = fields.next()?;
            path.starts_with(&mount_point).then_some((mount_point.len(), fs_type))
        })
        .max_by_key(|(len, _)| *len)
        .map(|(_, fs_type)| fs_type)
}

#[cfg(target_os = "linux")]
fn is_network(path: &Path) -> bool {
    let Some(existing) = existing_ancestor(path) else { return false };
    let Ok(real) = std::fs::canonicalize(existing) else { return false };
    let Ok(mounts) = std::fs::read_to_string("/proc/self/mounts") else { return false };
    mount_fs_type(&mounts, &real).is_some_and(is_network_fs_type)
}

#[cfg(target_os = "macos")]
fn is_network(path: &Path) -> bool {
    use std::ffi::{CStr, CString};
    use std::os::unix::ffi::OsStrExt;

    let Some(existing) = existing_ancestor(path) else { return false };
    let Ok(c_path) = CString::new(existing.as_os_str().as_bytes()) else { return false };
    let mut stats: libc::statfs = unsafe { std::mem::zeroed() };
    // SAFETY: `c_path` is NUL-terminated and `stats` is a valid statfs to write into.
    if unsafe { libc::statfs(c_path.as_ptr(), &mut stats) } != 0 {
        return false;
    }
    // SAFETY: statfs fills f_fstypename with a NUL-terminated name.
    let fs_type = unsafe { CStr::from_ptr(stats.f_fstypename.as_ptr()) };
    is_network_fs_type(&fs_type.to_string_lossy())
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn is_network(_path: &Path) -> bool {
    false
}

// -----------------------------------------------------------------------------------------
// Command
// -----------------------------------------------------------------------------------------

// Whether `path` is a risky place for a workspace, for the warnings when creating or
// opening one. Takes any path, not only ones in the fs scope: a new workspace's folder
// isn't granted yet, and the answer says no more about the folder than its kind of drive.
#[tauri::command]
pub async fn check_workspace_location(path: String) -> Option<LocationRisk> {
    location_risk(Path::new(&path))
}

// -----------------------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn service(path: &str) -> Option<String> {
        cloud_service(Path::new(path), &[])
    }

    #[test]
    fn recognises_cloud_folders_by_name() {
        assert_eq!(service(r"C:\Users\me\OneDrive\Documents\Notes").as_deref(), Some("OneDrive"));
        assert_eq!(service(r"C:\Users\me\OneDrive - Contoso\Notes").as_deref(), Some("OneDrive"));
        assert_eq!(service("/home/me/Dropbox/notes").as_deref(), Some("Dropbox"));
        assert_eq!(service(r"C:\Users\me\Dropbox (Personal)\Notes").as_deref(), Some("Dropbox"));
        assert_eq!(service(r"G:\My Drive\Notes").as_deref(), Some("Google Drive"));
        assert_eq!(service(r"C:\Users\me\iCloudDrive\Notes").as_deref(), Some("iCloud Drive"));
        assert_eq!(service("/home/me/Nextcloud/Notes").as_deref(), Some("Nextcloud"));
    }

    #[test]
    fn recognises_macos_cloud_storage_folders() {
        assert_eq!(
            service("/Users/me/Library/CloudStorage/OneDrive-Personal/Notes").as_deref(),
            Some("OneDrive")
        );
        assert_eq!(
            service("/Users/me/Library/CloudStorage/GoogleDrive-me@example.com/My Drive/Notes").as_deref(),
            Some("Google Drive")
        );
        assert_eq!(service("/Users/me/Library/CloudStorage/Box-Box/Notes").as_deref(), Some("Box"));
        assert_eq!(service("/Users/me/Library/CloudStorage/SomeCloud/Notes").as_deref(), Some("Somecloud"));
        assert_eq!(
            service("/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Notes").as_deref(),
            Some("iCloud Drive")
        );
    }

    #[test]
    fn recognises_a_folder_a_sync_client_announced() {
        let synced = [(PathBuf::from(r"C:\Users\me\Firmenablage"), "OneDrive")];
        assert_eq!(
            cloud_service(Path::new(r"C:\Users\me\Firmenablage\Notes"), &synced).as_deref(),
            Some("OneDrive")
        );
        assert_eq!(cloud_service(Path::new(r"C:\Users\me\Firmenablage2\Notes"), &synced), None);
    }

    #[test]
    fn leaves_ordinary_folders_alone() {
        assert_eq!(service(r"C:\Users\me\Documents\Notes"), None);
        assert_eq!(service("/home/me/notes/onedrive-export"), None);
        assert_eq!(service("/home/me/Library/Notes"), None);
        // Only whole folder names count.
        assert_eq!(service("/home/me/MyDropboxBackup/Notes"), None);
    }

    #[test]
    fn finds_the_mount_a_path_is_on() {
        let mounts = "\
/dev/sda1 / ext4 rw 0 0
server:/export /mnt/share nfs4 rw 0 0
//nas/notes /mnt/my\\040notes cifs rw 0 0
/dev/sdb1 /mnt/share/local ext4 rw 0 0
";
        assert_eq!(mount_fs_type(mounts, Path::new("/home/me/notes")), Some("ext4"));
        assert_eq!(mount_fs_type(mounts, Path::new("/mnt/share/notes")), Some("nfs4"));
        assert_eq!(mount_fs_type(mounts, Path::new("/mnt/my notes/work")), Some("cifs"));
        assert_eq!(mount_fs_type(mounts, Path::new("/mnt/share/local/notes")), Some("ext4"));
        // A mount point is a whole folder: /mnt/shared isn't on /mnt/share.
        assert_eq!(mount_fs_type(mounts, Path::new("/mnt/shared")), Some("ext4"));
    }

    #[test]
    fn tells_network_file_systems_from_local_ones() {
        for fs in ["nfs", "nfs4", "cifs", "smbfs", "afpfs", "webdav", "fuse.sshfs", "fuse.rclone"] {
            assert!(is_network_fs_type(fs), "{fs}");
        }
        for fs in ["ext4", "btrfs", "apfs", "hfs", "ntfs", "exfat", "fuse.ntfs-3g", "tmpfs"] {
            assert!(!is_network_fs_type(fs), "{fs}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_unc_path_is_on_the_network() {
        assert!(is_network(Path::new(r"\\nas\notes\Work")));
        assert!(!is_network(Path::new(r"C:\Users\me\Documents")));
    }

    #[test]
    fn risks_reach_the_webview_with_a_kind() {
        let json = |risk: LocationRisk| serde_json::to_string(&risk).unwrap();
        assert_eq!(json(LocationRisk::Network), r#"{"kind":"network"}"#);
        assert_eq!(
            json(LocationRisk::Cloud { service: "Dropbox".into() }),
            r#"{"kind":"cloud","service":"Dropbox"}"#
        );
    }
}
