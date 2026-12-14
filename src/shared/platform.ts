// ------------------------------------------------------------------------------
// Check if current app is tauri app
// ------------------------------------------------------------------------------

// Filesystem access only exists inside the Tauri desktop app; in a plain browser
// (`npm run dev` opened in a browser) there is no `__TAURI_INTERNALS__`.

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

// ------------------------------------------------------------------------------
// Coarse host-OS detection from the webview user agent. Works both inside the
// Tauri window (WKWebView on macOS, WebView2 on Windows) and in a plain browser
// (`npm run dev`), and needs no extra plugin or capability.
//
// Used to switch the window chrome per platform: macOS gets the native traffic
// lights (titleBarStyle "Overlay", see tauri.macos.conf.json) and a plain drag
// strip; Windows/Linux get the custom in-app window controls and the transparent,
// CSS-rounded shell.
// ------------------------------------------------------------------------------

function userAgent(): string {
  return typeof navigator !== 'undefined' ? navigator.userAgent : ''
}

// Not "Mac OS X": iPhones call themselves "like Mac OS X".
export function isMacOS(): boolean {
  return /Macintosh/i.test(userAgent())
}

export function isWindows(): boolean {
  return /Windows/i.test(userAgent())
}
