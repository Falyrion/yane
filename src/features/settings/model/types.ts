// The themes that come with the app (shared/styles/themes/, see builtInThemes).
export type BuiltInThemeId = 'dark' | 'light'

// The app's visual theme: a built-in theme, or a theme file in the workspace's
// themes/ folder as `custom:<file name>` (see themes/themeFile). Every theme
// builds on base.css, which is the Dark theme.
export type Theme = BuiltInThemeId | `custom:${string}`

// The user's settings for a workspace, saved one by one in its workspace store. Adding
// one needs no change to how they are read and written (see settingsState).
export interface AppSettings {
  theme: Theme
  // When true, imported images are scaled down (longest edge ≤ 2K) and converted
  // to WebP before saving; when false they're stored at original size and type.
  // SVG and GIF are always kept original regardless (see imageProcessing).
  optimizeImages: boolean
  // When true, the lines in the graph view show which way they point.
  graphArrows: boolean
  // When true, the sidebar is folded into a narrow rail of icons: the quick
  // actions at the top, and Home, Settings and the toggle at the bottom.
  sidebarCollapsed: boolean
  // When true, the sidebar's "Favourites" section shows only its title.
  sidebarFavouritesCollapsed: boolean
  // When true, the sidebar's "Recents" section shows only its title.
  sidebarRecentsCollapsed: boolean
  // When true, the sidebar's "Pages" section (the file tree) shows only its title.
  sidebarPagesCollapsed: boolean
}

// The defaults, used for every setting that was never saved or can't be read. A new
// workspace saves none, so Dark is the theme every new workspace starts with.
export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  optimizeImages: true,
  graphArrows: true,
  sidebarCollapsed: false,
  sidebarFavouritesCollapsed: false,
  sidebarRecentsCollapsed: true,
  sidebarPagesCollapsed: false,
}
