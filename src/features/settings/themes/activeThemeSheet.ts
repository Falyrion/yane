// Puts the active theme into the page: its CSS into one <style> element after the app's
// own styles (so it overrides base.css), and its id onto <html data-theme>.
//
// Code that can't use CSS variables (the canvases) re-reads the tokens when the theme
// changes (shared/theme/themeTokens.ts, onThemeChange). When the same theme's file changes, the
// id stays the same, so `data-theme-revision` is counted up instead.

const SHEET_ID = 'active-theme'

let revision = 0

function sheetElement(): HTMLStyleElement {
  const existing = document.getElementById(SHEET_ID)
  if (existing instanceof HTMLStyleElement) return existing
  const sheet = document.createElement('style')
  sheet.id = SHEET_ID
  document.head.append(sheet)
  return sheet
}

export function applyThemeSheet(id: string, css: string): void {
  if (typeof document === 'undefined') return
  const sheet = sheetElement()
  const cssChanged = sheet.textContent !== css
  if (cssChanged) sheet.textContent = css

  const root = document.documentElement
  if (root.dataset.theme !== id) root.dataset.theme = id
  else if (cssChanged) root.dataset.themeRevision = String(++revision)
}
