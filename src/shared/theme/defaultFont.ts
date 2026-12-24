import { onThemeChange, readToken } from '@/shared/theme/themeTokens'

// The app's default font is the theme's --app-font-family. Text on a canvas can't use a
// CSS variable, so it has to read the value, and draw again when that stops being right.

export function defaultFontFamily(): string {
  return readToken('--app-font-family', 'sans-serif')
}

// Calls back when the theme may have a different font, and when a font finishes loading,
// since text drawn before that came out in a fallback. Returns what stops it.
export function onDefaultFontChange(callback: () => void): () => void {
  const stopWatchingTheme = onThemeChange(callback)
  document.fonts.addEventListener('loadingdone', callback)
  return () => {
    stopWatchingTheme()
    document.fonts.removeEventListener('loadingdone', callback)
  }
}
