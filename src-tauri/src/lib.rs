use tauri::Manager;

// Grant the WebView access to a user-chosen workspace folder at runtime. The app's
// static capability scope (capabilities/default.json) only covers $APPCONFIG, and
// the asset protocol's static scope (tauri.conf.json) is empty, since a workspace can
// be any folder. So we extend both scopes here, letting the fs plugin and the asset
// protocol (used to render stored images) accept the path and everything beneath it.
//
// The fs plugin checks `runtime_scope.is_allowed() || capability_scope.is_allowed()`
// (see tauri-plugin-fs commands.rs), so this purely widens access, it never
// revokes anything. Nothing is persisted here: the frontend re-invokes
// this on every startup with the saved path (see src/features/workspace/notesRoot.ts).
#[tauri::command]
fn set_notes_root(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;

    // On macOS/Linux the scope's glob patterns don't let `*` / `**` match a path
    // component that starts with a dot (`require_literal_leading_dot`, true on Unix,
    // and the runtime scope always uses that default), so `<root>/**` never covers
    // `<root>/.yane`. Grant that folder by its literal name as well; on Windows
    // this is redundant but harmless.
    let app_dir = std::path::Path::new(&path).join(".yane");
    for dir in [std::path::Path::new(&path), app_dir.as_path()] {
        app.fs_scope()
            .allow_directory(dir, true)
            .map_err(|e| e.to_string())?;
        app.asset_protocol_scope()
            .allow_directory(dir, true)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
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

// The folders in a workspace's `.yane` folder that users put their own files in.
const USER_APP_FOLDERS: [&str; 2] = ["themes", "templates"];

// Open a workspace's themes or templates folder (<root>/.yane/themes) in Explorer /
// Finder, creating it first if it doesn't exist yet. Here for the same reason as
// open_pdf: the workspace can be any folder. Only a folder named in USER_APP_FOLDERS
// inside a `.yane` folder within the fs scope is accepted.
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
            .and_then(|parent| parent.file_name())
            .is_some_and(|name| name == ".yane");
    if !is_user_folder || !app.fs_scope().is_allowed(folder) {
        return Err("only a workspace's themes or templates folder can be opened".into());
    }
    std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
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
  tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .invoke_handler(tauri::generate_handler![set_notes_root, open_pdf, open_app_folder, reveal_path])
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
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
