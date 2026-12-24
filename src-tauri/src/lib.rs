use tauri::Manager;

mod backup;
mod content;
mod db;
mod export;
mod location;
mod media;
mod pages;
mod search;
mod state;
mod workspace;

// Grant the WebView access to a user-chosen workspace folder at runtime. The app's
// static capability scope (capabilities/default.json) only covers $APPCONFIG, and
// the asset protocol's static scope (tauri.conf.json) is empty, since a workspace can
// be any folder. So we extend both scopes here, to the workspace's files but not its
// database (see workspace::grant_webview_access).
//
// The fs plugin checks `runtime_scope.is_allowed() || capability_scope.is_allowed()`
// after refusing any path either one forbids (see tauri-plugin-fs commands.rs).
// Nothing is persisted here: the frontend re-invokes this on every startup with the
// saved path (see src/features/workspace/notesRoot.ts).
#[tauri::command]
fn set_notes_root(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;

    let root = std::path::Path::new(&path);
    workspace::grant_webview_access(&app.fs_scope(), &app.asset_protocol_scope(), root).map_err(|e| e.to_string())
}

// Open a PDF stored in the workspace with the system's default PDF viewer (the note
// editor's PDF block). Done here instead of through the opener plugin's JS API because
// that one's path scope is fixed in capabilities/default.json, while the workspace can
// be any folder. Only `.pdf` files inside the fs scope that set_notes_root grants are
// opened, so the WebView can't use this to launch anything else.
#[tauri::command]
fn open_pdf(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    use tauri_plugin_opener::OpenerExt;

    let file = std::path::Path::new(&path);
    let is_pdf = file
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"));
    if !is_pdf || !app.fs_scope().is_allowed(file) {
        return Err("only PDFs inside the workspace can be opened".into());
    }
    if !file.is_file() {
        return Err("the PDF file is missing".into());
    }
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

// The kinds of file a Markdown import copies into the new page: what an image or a
// PDF block can show.
const IMPORT_ASSET_EXTENSIONS: [&str; 9] = ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "pdf"];

// How many folder entries looking for a file by its name may go through, so a huge
// folder can't keep an import busy.
const IMPORT_SEARCH_LIMIT: usize = 50_000;

// The folder an imported Markdown file's images and PDFs are looked for in: the
// Obsidian vault it is in (the closest folder above it with a `.obsidian` folder),
// else its own folder.
fn import_root(note_dir: &std::path::Path) -> std::path::PathBuf {
    note_dir
        .ancestors()
        .find(|dir| dir.join(".obsidian").is_dir())
        .unwrap_or(note_dir)
        .to_path_buf()
}

// The first file named `name` in `root` or a folder beneath it, by breadth, leaving
// out hidden folders (like `.obsidian` and `.trash`). Obsidian finds an embedded
// file by its name alone, wherever it is in the vault.
fn find_by_name(root: &std::path::Path, name: &std::ffi::OsStr) -> Option<std::path::PathBuf> {
    let mut queue = std::collections::VecDeque::from([root.to_path_buf()]);
    let mut seen = 0;
    let mut loose_match = None;
    while let Some(dir) = queue.pop_front() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            seen += 1;
            if seen > IMPORT_SEARCH_LIMIT {
                return loose_match;
            }
            let path = entry.path();
            let entry_name = entry.file_name();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                if !entry_name.to_string_lossy().starts_with('.') {
                    queue.push_back(path);
                }
            } else if kind.is_file() {
                if entry_name == name {
                    return Some(path);
                }
                if loose_match.is_none() && entry_name.to_string_lossy().eq_ignore_ascii_case(&name.to_string_lossy()) {
                    loose_match = Some(path);
                }
            }
        }
    }
    loose_match
}

// Reads an image or PDF that an imported Markdown file shows, for the Markdown import
// to copy into the new page. `markdown_path` is the file being imported, which the
// open dialog put in the fs scope; `reference` is the path or name written in it.
//
// The WebView may only read the file it picked, so this reads the files next to it.
// It reads nothing but images and PDFs, and only from the file's own folder and those
// beneath it, or from the whole Obsidian vault the file is in (see import_root). A
// path is tried from the file's folder and from that root, then the file is looked
// for by its name. The bytes come back as they are, not as a JSON array.
#[tauri::command]
async fn read_import_asset(app: tauri::AppHandle, markdown_path: String, reference: String) -> Result<tauri::ipc::Response, String> {
    use tauri_plugin_fs::FsExt;

    let markdown = std::path::Path::new(&markdown_path);
    if !app.fs_scope().is_allowed(markdown) || !markdown.is_file() {
        return Err("only files next to a picked Markdown file can be read".into());
    }
    let wanted = std::path::Path::new(&reference);
    let allowed = wanted
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| IMPORT_ASSET_EXTENSIONS.iter().any(|kind| ext.eq_ignore_ascii_case(kind)));
    if !allowed {
        return Err("only images and PDFs can be imported".into());
    }

    let note_dir = markdown.parent().ok_or("the Markdown file has no folder")?;
    let root = import_root(note_dir);
    let root_real = std::fs::canonicalize(&root).map_err(|e| e.to_string())?;

    let candidates = [note_dir.join(wanted), root.join(wanted)];
    let by_name = || wanted.file_name().and_then(|name| find_by_name(&root, name));
    let found = candidates
        .into_iter()
        .chain(std::iter::once_with(by_name).flatten())
        .find_map(|path| {
            // Resolves `..` and links, so the check below sees where the file really is.
            let real = std::fs::canonicalize(&path).ok()?;
            (real.starts_with(&root_real) && real.is_file()).then_some(real)
        })
        .ok_or("the file wasn't found")?;

    std::fs::read(found).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

// The folders at a workspace's root that users put their own files in.
const USER_APP_FOLDERS: [&str; 2] = ["themes", "templates"];

// Open a workspace's themes or templates folder (<root>/themes) in Explorer / Finder,
// creating it first if it doesn't exist yet. Here for the same reason as open_pdf: the
// workspace can be any folder. Only a folder named in USER_APP_FOLDERS, right inside a
// workspace (a folder with a workspace database) within the fs scope, is accepted.
#[tauri::command]
fn open_app_folder(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    use tauri_plugin_opener::OpenerExt;

    let folder = std::path::Path::new(&path);
    let is_user_folder = folder
        .file_name()
        .is_some_and(|name| USER_APP_FOLDERS.iter().any(|allowed| name == *allowed))
        && folder
            .parent()
            .is_some_and(|root| workspace::database_path(root).is_file());
    if !is_user_folder || !app.fs_scope().is_allowed(folder) {
        return Err("only a workspace's themes or templates folder can be opened".into());
    }
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

// Open a workspace's root folder in Explorer / Finder. Here for the same reason as
// open_pdf. Only a workspace (a folder with a workspace database) within the fs scope is
// accepted. Unlike reveal_path, this shows what's in the folder, not the folder selected
// in its parent.
#[tauri::command]
fn open_workspace_folder(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    use tauri_plugin_opener::OpenerExt;

    let root = std::path::Path::new(&path);
    if !app.fs_scope().is_allowed(root) || !workspace::database_path(root).is_file() {
        return Err("only a workspace's folder can be opened".into());
    }
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

// Show a file or folder in Explorer / Finder, selected ("Reveal in file explorer" and
// the exports). Only paths inside the fs scope (the workspace, or a file the user just
// picked in a save dialog) are accepted. On Windows / Linux the opener plugin's reveal
// works as is; macOS needs its own, see reveal_in_finder.
//
// Async so it runs off the main thread, as the plugin's own command does: on Windows the
// reveal (a shell call) then never holds up the window; on macOS the AppKit part is
// sent to the main thread explicitly.
#[tauri::command]
async fn reveal_path(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;

    let target = std::path::PathBuf::from(path);
    if !app.fs_scope().is_allowed(&target) {
        return Err("only paths inside the workspace can be revealed".into());
    }

    #[cfg(target_os = "macos")]
    {
        let target = std::fs::canonicalize(&target).map_err(|e| e.to_string())?;
        app.run_on_main_thread(move || reveal_in_finder(&target))
            .map_err(|e| e.to_string())
    }

    #[cfg(not(target_os = "macos"))]
    {
        tauri_plugin_opener::reveal_item_in_dir(target).map_err(|e| e.to_string())
    }
}

// Since macOS 14 an app can't bring another to the front on its own: the app in front
// (this one, as the user just clicked in it) has to yield activation to it first.
// Without that, Finder selects the file but stays behind the window, which is what the
// opener plugin's reveal (and `open -R`, run from a background process) end up doing.
// So: yield to Finder, select the file, then ask Finder to come forward. AppKit calls,
// hence on the main thread.
#[cfg(target_os = "macos")]
fn reveal_in_finder(path: &std::path::Path) {
    use objc2::{runtime::NSObjectProtocol, sel, MainThreadMarker};
    use objc2_app_kit::{
        NSApplication, NSApplicationActivationOptions, NSRunningApplication, NSWorkspace,
    };
    use objc2_foundation::{ns_string, NSArray, NSString, NSURL};

    let Some(mtm) = MainThreadMarker::new() else { return };
    let finder = ns_string!("com.apple.finder");

    let ns_app = NSApplication::sharedApplication(mtm);
    if ns_app.respondsToSelector(sel!(yieldActivationToApplicationWithBundleIdentifier:)) {
        ns_app.yieldActivationToApplicationWithBundleIdentifier(finder);
    }

    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    NSWorkspace::sharedWorkspace().activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&[url]));

    if let Some(running) = NSRunningApplication::runningApplicationsWithBundleIdentifier(finder).firstObject() {
        #[allow(deprecated)]
        running.activateWithOptions(NSApplicationActivationOptions::empty());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let mut builder = tauri::Builder::default();

  // A second start of the app brings the running window to the front instead of opening
  // another one. Two windows would each keep their own copy of the open workspace and
  // overwrite each other's changes (the workspace lock would refuse the second anyway).
  // Must be the first plugin.
  #[cfg(desktop)]
  {
    builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
      if let Some(window) = app.webview_windows().into_values().next() {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
      }
    }));
  }

  builder
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .manage(workspace::WorkspaceState::default())
    .invoke_handler(tauri::generate_handler![
      set_notes_root,
      open_pdf,
      open_app_folder,
      open_workspace_folder,
      reveal_path,
      read_import_asset,
      workspace::is_workspace,
      workspace::create_workspace,
      workspace::open_workspace,
      workspace::close_workspace,
      workspace::rename_workspace,
      location::check_workspace_location,
      pages::commands::load_tree,
      pages::commands::load_page_row,
      pages::commands::create_page,
      pages::commands::update_page_meta,
      pages::commands::move_page,
      pages::commands::delete_page,
      content::commands::load_page,
      content::commands::save_page_content,
      content::commands::save_page_links,
      content::commands::load_links,
      content::commands::load_board,
      content::commands::save_board,
      content::commands::delete_boards_except,
      search::commands::search_pages,
      state::commands::load_favourites,
      state::commands::add_favourite,
      state::commands::remove_favourite,
      state::commands::load_recents,
      state::commands::record_open,
      state::commands::load_page_view,
      state::commands::save_page_view,
      state::commands::load_local_state,
      state::commands::save_local_state,
      state::commands::load_settings,
      state::commands::save_settings,
      media::commands::register_media,
      export::commands::export_markdown,
      backup::commands::restore_backup,
      backup::commands::backup_workspace,
    ])
    .setup(|app| {
      // The main window is built here instead of from tauri.conf.json (it has
      // "create": false there) so we can turn on clipboard access: on Windows this
      // lets the WebView read the clipboard (navigator.clipboard.read) without a
      // permission prompt, which the note editor's right-click "Paste" needs. The
      // window's settings still come from the config entry.
      let window_config = app
        .config()
        .app
        .windows
        .first()
        .expect("tauri.conf.json defines the main window")
        .clone();
      tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)?
        .enable_clipboard_access()
        .build()?;

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      // Close the open workspace as the app ends, so its database is left as one
      // self-contained file. The window has already saved what was pending (see
      // useContentFile's close handler).
      if let tauri::RunEvent::Exit = event {
        app.state::<workspace::WorkspaceState>().close();
      }
    });
}
