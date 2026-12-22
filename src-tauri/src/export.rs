// Markdown export: a note written as a Markdown file where the user picked in a save
// dialog, with the media files it links to (`./images/<name>`, `./pdf/<name>`) copied next
// to it, so the links work in any Markdown editor.
//
// Here rather than in the WebView because the save dialog only lets the WebView write the
// one file that was picked: the folders next to it are out of its reach.

use crate::media::{kind_folder, media_path, split_file_name};
use crate::pages::invalid;
use crate::workspace::WorkspaceError;
use serde::Deserialize;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

// The extensions a Markdown export may have.
const MARKDOWN_EXTENSIONS: [&str; 2] = ["md", "markdown"];

// A media file an export links to: its kind and its name in media/.
#[derive(Debug, Deserialize)]
pub struct ExportedFile {
    pub kind: String,
    pub name: String,
}

// Writes `text` to `markdown` after copying `files` from the workspace at `root` into the
// folders next to it named as in media/ (`images/`, `pdf/`), so the file never links to a
// copy that isn't there yet. A file of the same name there is replaced, as is an earlier
// export, which the save dialog has asked about. The text is written to a temp file
// first and renamed into place, so a failed write leaves the earlier export as it was.
//
// A file that is missing from media/ or can't be copied is left out, and its name
// returned, sorted. Refuses, before writing anything, a path that isn't a Markdown file
// in an existing folder, and a file that isn't named as a media file of a known kind.
pub fn write_markdown_export(root: &Path, markdown: &Path, text: &str, files: &[ExportedFile]) -> Result<Vec<String>, WorkspaceError> {
    let is_markdown = markdown
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| MARKDOWN_EXTENSIONS.iter().any(|allowed| ext.eq_ignore_ascii_case(allowed)));
    let (Some(dir), Some(file_name)) = (markdown.parent(), markdown.file_name()) else {
        return Err(invalid(format!("{} isn't a file path", markdown.display())));
    };
    if !is_markdown || !dir.is_dir() {
        return Err(invalid(format!("{} isn't a Markdown file in an existing folder", markdown.display())));
    }

    let mut copies = BTreeSet::new();
    for file in files {
        match (kind_folder(&file.kind), split_file_name(&file.name)) {
            (Some(folder), Some(_)) => copies.insert((folder, file.name.as_str())),
            _ => return Err(invalid(format!("{} isn't a {} media file", file.name, file.kind))),
        };
    }

    let mut left_out = Vec::new();
    for (folder, name) in copies {
        if let Err(err) = copy_media(root, dir, folder, name) {
            log::warn!("left {folder}/{name} out of the export {}: {err}", markdown.display());
            left_out.push(name.to_string());
        }
    }
    left_out.sort();

    let mut temp_name = file_name.to_os_string();
    temp_name.push(".tmp");
    let temp = dir.join(temp_name);
    let written = std::fs::write(&temp, text).and_then(|()| std::fs::rename(&temp, markdown));
    if let Err(err) = written {
        let _ = std::fs::remove_file(&temp);
        return Err(WorkspaceError::Failed { message: format!("couldn't write {}: {err}", markdown.display()) });
    }
    Ok(left_out)
}

// Copies media/<folder>/<name> into <dir>/<folder>/. A target that is the file itself (an
// export into media/) is left as it is: copying a file onto itself would empty it.
fn copy_media(root: &Path, dir: &Path, folder: &str, name: &str) -> std::io::Result<()> {
    let source = media_path(root, folder, name);
    let target_dir = dir.join(folder);
    let target: PathBuf = target_dir.join(name);
    if same_file(&source, &target) {
        return Ok(());
    }
    if !source.is_file() {
        return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "it isn't in media/"));
    }
    std::fs::create_dir_all(&target_dir)?;
    std::fs::copy(&source, &target).map(|_| ())
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

// -----------------------------------------------------------------------------------------
// Commands
// -----------------------------------------------------------------------------------------

pub mod commands {
    use super::*;
    use crate::workspace::with_open_workspace;

    // `path` is the file the save dialog just put in the fs scope. The copying runs after
    // the workspace's root is read, so a large file never holds up the database.
    #[tauri::command]
    pub async fn export_markdown(
        app: tauri::AppHandle,
        path: String,
        text: String,
        files: Vec<ExportedFile>,
    ) -> Result<Vec<String>, WorkspaceError> {
        use tauri_plugin_fs::FsExt;
        let markdown = PathBuf::from(path);
        if !app.fs_scope().is_allowed(&markdown) {
            return Err(WorkspaceError::NotAllowed);
        }
        let root = with_open_workspace(app, |w| Ok(w.root.clone())).await?;
        tauri::async_runtime::spawn_blocking(move || write_markdown_export(&root, &markdown, &text, &files))
            .await
            .map_err(|err| WorkspaceError::Failed { message: err.to_string() })?
    }
}

#[cfg(test)]
mod tests;
