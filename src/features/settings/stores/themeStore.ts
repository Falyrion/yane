import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { loadSettings, persistSettings } from '../settingsState'
import { DEFAULT_SETTINGS, type Theme } from '../model/types'
import { BUILT_IN_THEMES, builtInTheme, savedTheme, type ThemeEntry } from '../themes/builtInThemes'
import { readWorkspaceThemes, watchWorkspaceThemes, type WorkspaceTheme } from '../themes/workspaceThemes'
import { themeFileName } from '../themes/themeFile'
import { applyThemeSheet } from '../themes/activeThemeSheet'

// Central theme state for the whole app. `theme` is the chosen theme: a built-in one or a
// file in the workspace's .yane/themes/ folder. A watcher puts the theme in use into
// the page (activeThemeSheet), so changing `theme` re-themes everything.
//
// The choice is saved in <root>/.yane/settings.json. It's loaded at startup and on
// every workspace switch (App.vue), together with the workspace's themes, and the themes
// folder is watched, so saving a theme file shows the change right away.
export const useThemeStore = defineStore('theme', () => {
  const theme = ref<Theme>(DEFAULT_SETTINGS.theme)
  const workspaceThemes = ref<WorkspaceTheme[]>([])

  // The chosen theme, or undefined if it's a workspace theme whose file is gone (or a
  // name this version doesn't know).
  const chosen = computed<ThemeEntry | undefined>(
    () => builtInTheme(theme.value) ?? workspaceThemes.value.find((entry) => entry.id === theme.value),
  )

  // The file name of a chosen workspace theme that isn't in the themes folder. The setting
  // is kept, so putting the file back brings the theme back; until then Dark is used.
  const missingFile = computed(() => (chosen.value ? null : themeFileName(theme.value)))

  // The theme in the page: the chosen one, else Dark (base.css alone).
  const applied = computed<ThemeEntry>(() => chosen.value ?? BUILT_IN_THEMES[0])

  // Runs right away, including for the default, so the app is themed from the first
  // render. No I/O, so this is safe before settings.json has been read.
  watch(
    () => [applied.value.id, applied.value.css] as const,
    ([id, css]) => applyThemeSheet(id, css),
    { immediate: true },
  )

  // Each read of the folder gets a number, and only the latest one is used, so a slow read
  // (or one from the workspace before a switch) can't overwrite a newer list.
  let lastRead = 0
  async function readThemes(): Promise<WorkspaceTheme[] | null> {
    const read = ++lastRead
    const themes = await readWorkspaceThemes()
    return read === lastRead ? themes : null
  }

  async function refreshWorkspaceThemes() {
    const themes = await readThemes()
    if (themes) workspaceThemes.value = themes
  }

  let stopWatching: (() => void) | null = null
  let lastWatch = 0
  async function watchThemesFolder() {
    stopWatching?.()
    stopWatching = null
    const started = ++lastWatch
    try {
      const stop = await watchWorkspaceThemes(() => void refreshWorkspaceThemes())
      if (started === lastWatch) stopWatching = stop
      else stop() // A newer workspace started its own watch meanwhile.
    } catch (err) {
      console.warn('[themes] the themes folder is not watched:', err)
    }
  }

  // Load the choice and the workspace's themes, at startup and after a workspace switch.
  // Both are read before either is set, so a workspace theme doesn't first show as
  // missing. Missing/unreadable settings (first run, or outside Tauri) leave the default.
  // Setting `theme` here doesn't write it back, so loading isn't taken for a user edit. The
  // one exception: a built-in theme this version doesn't have becomes Dark, and that is
  // saved, so settings.json no longer names it (see savedTheme).
  async function load() {
    const [settings, themes] = await Promise.all([loadSettings(), readThemes()])
    if (themes) workspaceThemes.value = themes
    const saved = savedTheme(settings.theme)
    theme.value = saved
    if (saved !== settings.theme) void persistSettings({ theme: saved })
    void watchThemesFolder()
  }

  // A user's choice: use it and save it into the shared settings object (merged, so the
  // other preferences in settings.json are kept, see settingsState).
  function setTheme(value: Theme) {
    theme.value = value
    void persistSettings({ theme: value })
  }

  return { theme, chosen, workspaceThemes, missingFile, load, setTheme, refreshWorkspaceThemes }
})
