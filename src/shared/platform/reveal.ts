// Shows a file or folder in the OS file explorer (Explorer / Finder), selected.
//
// Goes through the `reveal_path` Rust command rather than the opener plugin's
// revealItemInDir: on macOS that one leaves Finder behind the app's window, so the
// command runs `open -R` there instead, which brings Finder to the front. Only paths
// inside the fs scope are accepted (the workspace, or a file just picked in a save
// dialog). Throws when the path is missing or the OS refuses; callers treat revealing
// as best-effort. Loaded lazily, so the browser build never touches Tauri's API.
export async function revealInExplorer(path: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('reveal_path', { path })
}
