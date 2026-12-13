import { isTauri } from '@/shared/platform'

// Opens an http(s) link in the system's browser. In the desktop app a plain link would
// navigate the app's own window away; in the browser build this opens a new tab.
export async function openExternalUrl(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank', 'noopener')
    return
  }
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
  } catch (err) {
    console.error('[link] failed to open the link:', err)
  }
}
