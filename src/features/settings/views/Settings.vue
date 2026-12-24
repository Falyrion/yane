<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { storeToRefs } from 'pinia'
  import { useRoute, useRouter } from 'vue-router'
  import { useI18n } from 'vue-i18n'
  import { SUPPORTED_LOCALES } from '@/shared/i18n'
  import { DATE_FORMATS, TIME_FORMATS, formatDate, formatTime } from '@/shared/time/dateTime'
  import { CALENDARS } from '@/shared/time/calendar'
  import { useThemeStore } from '@/features/settings/stores/themeStore'
  import { useLanguageStore } from '@/features/settings/stores/languageStore'
  import { useDateTimePrefsStore } from '@/features/settings/stores/dateTimePrefsStore'
  import { useImagePrefsStore } from '@/features/settings/stores/imagePrefsStore'
  import { locationRiskTitle, openWorkspaceFolder, useRootPathStore } from '@/features/workspace'
  import { LATEST_RELEASE_URL, useUpdatesStore } from '@/features/updates'
  import { BUILT_IN_THEMES } from '@/features/settings/themes/builtInThemes'
  import { openThemesFolder } from '@/features/settings/themes/workspaceThemes'
  import { useThemePreviews } from '@/features/settings/themes/themePreviews'
  import ThemeCard from '@/features/settings/components/ThemeCard.vue'
  import { isMacOS, isTauri } from '@/shared/platform'
  import { openExternalUrl } from '@/shared/platform/openExternalUrl'
  import { REPOSITORY_URL } from '@/shared/repository'
  import { RubberSegment } from '@/shared/ui/rubber-segment'
  import { Checkbox } from '@/shared/ui/checkbox'
  // The app's version. package.json is the one place it's set: tauri.conf.json reads
  // it from there too. Only this field ends up in the build.
  import { version as appVersion } from '../../../../package.json'

  const { t } = useI18n()

  // -----------------------------------------------------------------------
  // Tabs
  // -----------------------------------------------------------------------
  // The page's parts. The one shown is in the address (?tab=info), so the license pages
  // can lead back to Info and a reload stays on it. App-Settings has no ?tab.
  type SettingsTab = 'app' | 'workspace' | 'info'

  const route = useRoute()
  const router = useRouter()

  const tabs = computed<{ value: SettingsTab; label: string }[]>(() => [
    { value: 'app', label: t('settings.tabs.app') },
    { value: 'workspace', label: t('settings.tabs.workspace') },
    { value: 'info', label: t('settings.tabs.info') },
  ])

  const activeTab = computed<SettingsTab>({
    get: () => {
      const { tab } = route.query
      return tab === 'workspace' || tab === 'info' ? tab : 'app'
    },
    set: (tab) => void router.replace({ query: tab === 'app' ? {} : { tab } }),
  })

  // -----------------------------------------------------------------------
  // Theme
  // -----------------------------------------------------------------------
  // The built-in themes, then the ones in the workspace's themes folder, which the
  // store keeps current while the folder changes.
  const themeStore = useThemeStore()
  const { theme, chosen, workspaceThemes, missingFile } = storeToRefs(themeStore)
  const themesFolderError = ref<string | null>(null)

  // Every theme in one grid, the built-in ones first. Each card's drawing gets its
  // theme's colors from the preview styles, kept while Settings is open.
  const allThemes = computed(() => [...BUILT_IN_THEMES, ...workspaceThemes.value])
  const previewKey = useThemePreviews(allThemes)

  // What the chosen theme's file says about itself (author, description, version, url),
  // or null when it sets none of them.
  const chosenDetails = computed(() => {
    const details = chosen.value?.details
    return details && Object.keys(details).length ? details : null
  })

  // The address without "https://" and a trailing "/", which is all a reader needs.
  function shortUrl(url: string): string {
    return url.replace(/^https?:\/\//i, '').replace(/\/$/, '')
  }

  async function openFolder() {
    themesFolderError.value = null
    try {
      await openThemesFolder()
    } catch (err) {
      console.error('[themes] failed to open the themes folder:', err)
      themesFolderError.value = t('settings.theme.openFolderFailed', { error: String(err) })
    }
  }

  const languageStore = useLanguageStore()

  // Each language by its own name ("Deutsch"), so it can be found whatever language the
  // app is in now.
  const languages = SUPPORTED_LOCALES.map(({ code, name }) => ({ value: code, label: name, lang: code }))

  const activeLanguage = computed({
    get: () => languageStore.active,
    set: (code) => void languageStore.setLanguage(code),
  })

  // Each format shown by an example. Its day can't be a month and its hour is past noon,
  // so the formats can't be mixed up. The dates are in the picked calendar.
  const EXAMPLE_TIME = new Date(2026, 11, 24, 15, 30)
  const dateFormats = computed(() => DATE_FORMATS.map((format) => ({ value: format, label: formatDate(EXAMPLE_TIME, format) })))
  const timeFormats = TIME_FORMATS.map((format) => ({ value: format, label: formatTime(EXAMPLE_TIME, format) }))

  const calendars = computed(() => CALENDARS.map((id) => ({ value: id, label: t(`shared.calendar.names.${id}`) })))

  const dateTimePrefsStore = useDateTimePrefsStore()

  const activeCalendar = computed({
    get: () => dateTimePrefsStore.calendar,
    set: (id) => void dateTimePrefsStore.setCalendar(id),
  })
  const activeDateFormat = computed({
    get: () => dateTimePrefsStore.dateFormat,
    set: (format) => void dateTimePrefsStore.setDateFormat(format),
  })
  const activeTimeFormat = computed({
    get: () => dateTimePrefsStore.timeFormat,
    set: (format) => void dateTimePrefsStore.setTimeFormat(format),
  })

  const imagePrefsStore = useImagePrefsStore()
  const { optimizeImages } = storeToRefs(imagePrefsStore)


  const rootPathStore = useRootPathStore()
  const { path, activeName, checkForUpdates, locationRisk } = storeToRefs(rootPathStore)

  const updatesStore = useUpdatesStore()
  const { result: updateResult, checking: checkingForUpdates } = storeToRefs(updatesStore)

  // -----------------------------------------------------------------------
  // Workspace name
  // -----------------------------------------------------------------------
  // The field holds a draft. It's saved when the field is left or Enter is
  // pressed; Esc puts the saved name back.
  const nameDraft = ref(activeName.value ?? '')
  const nameError = ref<string | null>(null)

  watch(activeName, (name) => {
    nameDraft.value = name ?? ''
    nameError.value = null
  })

  async function saveName() {
    if (activeName.value === null) return
    if (nameDraft.value.trim() === activeName.value) {
      nameDraft.value = activeName.value
      nameError.value = null
      return
    }
    try {
      nameError.value = await rootPathStore.rename(nameDraft.value)
    } catch (err) {
      console.error('[workspace] failed to rename workspace:', err)
      nameError.value = t('settings.workspace.saveFailed', { error: String(err) })
    }
  }

  function revertName(event: KeyboardEvent) {
    nameDraft.value = activeName.value ?? ''
    nameError.value = null
    ;(event.target as HTMLInputElement).blur()
  }

  // -----------------------------------------------------------------------
  // Workspace folder
  // -----------------------------------------------------------------------
  // macOS calls its file manager Finder; elsewhere it's the file explorer.
  const revealLabel = computed(() => t(isMacOS() ? 'settings.workspace.revealFinder' : 'settings.workspace.revealExplorer'))
  const workspaceFolderError = ref<string | null>(null)

  watch(path, () => {
    workspaceFolderError.value = null
  })

  async function revealWorkspace() {
    workspaceFolderError.value = null
    try {
      await openWorkspaceFolder()
    } catch (err) {
      console.error('[workspace] failed to open the workspace folder:', err)
      workspaceFolderError.value = t('settings.workspace.revealFailed', { error: String(err) })
    }
  }

  // -----------------------------------------------------------------------
  // Backup
  // -----------------------------------------------------------------------
  // A copy of the workspace in a folder the user picks. The daily copies need nothing
  // from here.
  const backupWithFiles = ref(true)
  const backingUp = ref(false)
  // Where the last backup went, or why it failed. Cleared when the workspace changes.
  const backupResult = ref<{ kind: 'saved'; folder: string } | { kind: 'error'; message: string } | null>(null)

  watch(path, () => {
    backupResult.value = null
  })

  async function backUp() {
    if (backingUp.value) return
    backingUp.value = true
    try {
      const outcome = await rootPathStore.backUp(backupWithFiles.value)
      if (outcome.kind !== 'cancelled') backupResult.value = outcome
    } finally {
      backingUp.value = false
    }
  }
</script>

<template>
  <!-- Laid out like the home page (Home.vue): a centred column of sections, each
       with a title, a divider line below it and its content. -->
  <main class="settings">

    <!-- Switches between the parts. Stays at the top while the page scrolls. -->
    <div class="settings__tabs">
      <div class="settings__tabs-inner">
        <RubberSegment v-model="activeTab" :items="tabs" :label="t('settings.tabs.label')" block wrap />
      </div>
    </div>

    <div v-if="activeTab === 'app'" class="settings__inner">

      <!-- ------------------------------------------------------------------
      Title
      ------------------------------------------------------------------- -->

      <header class="settings__header">
        <!-- <h1 class="settings__title">{{ t('settings.title') }}</h1> -->
      </header> 

      <!-- ------------------------------------------------------------------
      Theme
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.theme.title') }}</h2>

        <!-- The built-in themes, then the workspace's own (from themes/), each
             drawn in its own colors and title font. Theme names are names (from each
             file's @name), so they aren't translated. -->
        <div class="theme-grid">
          <ThemeCard
            v-for="entry in allThemes"
            :key="entry.id"
            :name="entry.name"
            :preview-key="previewKey(entry.id)"
            :active="theme === entry.id"
            :title="'fileName' in entry ? entry.fileName : undefined"
            @select="themeStore.setTheme(entry.id)"
          />
        </div>

        <!-- The chosen theme's details, only the ones its file sets. Names, descriptions
             and authors come from the file, so they aren't translated. -->
        <div v-if="chosenDetails" class="theme-details">
          <p v-if="chosenDetails.version || chosenDetails.author" class="theme-details__meta">
            <span v-if="chosenDetails.version">{{ t('settings.theme.version', { version: chosenDetails.version }) }}</span>
            <span v-if="chosenDetails.version && chosenDetails.author" aria-hidden="true"> · </span>
            <span v-if="chosenDetails.author">{{ t('settings.theme.author', { author: chosenDetails.author }) }}</span>
          </p>
          <p v-if="chosenDetails.description" class="theme-details__description">{{ chosenDetails.description }}</p>
          <a
            v-if="chosenDetails.url"
            class="theme-details__url"
            :href="chosenDetails.url"
            :title="chosenDetails.url"
            @click.prevent="openExternalUrl(chosenDetails.url)"
          >{{ shortUrl(chosenDetails.url) }}</a>
        </div>

        <p v-if="missingFile" class="field__error" role="alert">
          {{ t('settings.theme.missingFile', { file: missingFile }) }}
        </p>

        <p class="settings__info-text">{{ t('settings.theme.info') }}</p>

        <div class="theme-buttons">
          <!-- Outside the desktop app there's no folder to open: it says so instead. -->
          <button type="button" class="theme-button" @click="openFolder">
            {{ t('settings.theme.openFolder') }}
          </button>
        </div>

        <p v-if="themesFolderError" class="field__error" role="alert">{{ themesFolderError }}</p>
      </section>

      <!-- ------------------------------------------------------------------
      Language (saved in config.json for the whole app, see languageStore)
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.language.title') }}</h2>

        <RubberSegment
          v-model="activeLanguage"
          class="settings__segment"
          :items="languages"
          :label="t('settings.language.title')"
        />

        <p class="settings__info-text">{{ t('settings.language.info') }}</p>
      </section>

      <!-- ------------------------------------------------------------------
      Date format (saved like the calendar)
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.date.title') }}</h2>

        <RubberSegment
          v-model="activeDateFormat"
          class="settings__segment"
          :items="dateFormats"
          :label="t('settings.date.title')"
        />
      </section>

      <!-- ------------------------------------------------------------------
      Time format (saved like the calendar)
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.time.title') }}</h2>

        <RubberSegment
          v-model="activeTimeFormat"
          class="settings__segment"
          :items="timeFormats"
          :label="t('settings.time.title')"
        />
      </section>

      <!-- ------------------------------------------------------------------
      Calendar (saved in config.json for the whole app, see dateTimePrefsStore)
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.calendar.title') }}</h2>

        <RubberSegment
          v-model="activeCalendar"
          class="settings__segment"
          :items="calendars"
          :label="t('settings.calendar.title')"
          wrap
        />
      </section>

      <!-- ------------------------------------------------------------------
      Updates (saved in config.json for the whole app, see rootPathStore). The button to
      check right away is in Info. The browser demo is always the newest version, so
      there's nothing to check there.
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.updates.title') }}</h2>

        <Checkbox
          :model-value="checkForUpdates"
          :disabled="!isTauri()"
          @update:model-value="rootPathStore.setCheckForUpdates"
        >
          {{ t('updates.checkOnStart') }}
        </Checkbox>

        <p class="settings__info-text">{{ t('updates.info') }}</p>
      </section>

    </div>

    <!-- --------------------------------------------------------------------
    Workspace
    --------------------------------------------------------------------- -->

    <div v-else-if="activeTab === 'workspace'" class="settings__inner">

      <header class="settings__header">
        <!-- <h1 class="settings__title">{{ t('settings.tabs.workspace') }}</h1> -->
      </header>

      <!-- ------------------------------------------------------------------
      Workspace: name and location (styled like the welcome page's fields)
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.workspace.title') }}</h2>

        <div class="field">
          <!-- <label for="workspace-name" class="field__label">Name</label> -->
          <!-- <span>Name</span> -->

          <input
            id="workspace-name"
            v-model="nameDraft"
            class="field__input"
            type="text"
            maxlength="100"
            autocomplete="off"
            spellcheck="false"
            :disabled="activeName === null || !isTauri()"
            @change="saveName"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @keydown.esc="revertName"
          />
          <p v-if="nameError" class="field__error" role="alert">{{ nameError }}</p>
          <!-- <p v-else class="field__hint">This will not rename the folder on disk.</p> -->

          <!-- <p class="settings__info-text">
            This will not rename the folder on disk.
          </p> -->

          <p class="settings__info-text">
            {{ t('settings.workspace.info', { path: path ?? t('settings.workspace.pathUnavailable') }) }}
          </p>

          <!-- The workspace's folder is synced by a cloud service, or on a network drive -->
          <p v-if="locationRisk" class="field__error" role="alert">
            <strong>{{ locationRiskTitle(locationRisk) }}.</strong>
            {{ t('workspace.location.why') }}
            {{ t('workspace.location.moveAdvice', { option: t('workspace.open.submit') }) }}
          </p>
        </div>

        <div class="theme-buttons">
          <!-- Outside the desktop app there's no folder to open: it says so instead. -->
          <button type="button" class="theme-button" :disabled="activeName === null" @click="revealWorkspace">
            {{ revealLabel }}
          </button>
        </div>

        <p v-if="workspaceFolderError" class="field__error" role="alert">{{ workspaceFolderError }}</p>
      </section>

      <!-- ------------------------------------------------------------------
      Images
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.images.title') }}</h2>

        <Checkbox :model-value="optimizeImages" @update:model-value="imagePrefsStore.setOptimizeImages">
          {{ t('settings.images.optimize') }}
        </Checkbox>

        <p class="settings__info-text">{{ t('settings.images.info') }}</p>

      </section>

      <!-- ------------------------------------------------------------------
      Backup of the workspace into a folder the user picks. Desktop only: the browser
      demo has nothing on disk to back up.
      ------------------------------------------------------------------- -->

      <section class="settings__section">
        <h2 class="settings__section-title">{{ t('settings.backup.title') }}</h2>

        <Checkbox v-model="backupWithFiles" :disabled="!isTauri() || backingUp">
          {{ t('settings.backup.withFiles') }}
        </Checkbox>

        <div class="theme-buttons">
          <button type="button" class="theme-button" :disabled="!isTauri() || activeName === null || backingUp" @click="backUp">
            {{ backingUp ? t('settings.backup.running') : t('settings.backup.now') }}
          </button>
        </div>

        <p v-if="backupResult?.kind === 'saved'" class="settings__info-text" role="status">
          {{ t('settings.backup.saved', { path: backupResult.folder }) }}
        </p>
        <p v-else-if="backupResult?.kind === 'error'" class="field__error" role="alert">{{ backupResult.message }}</p>

        <p class="settings__info-text">{{ t('settings.backup.info') }}</p>
      </section>

    </div>

    <!-- --------------------------------------------------------------------
    Info
    --------------------------------------------------------------------- -->

    <div v-else class="settings__inner">

      <header class="settings__header">
        <!-- <h1 class="settings__title">{{ t('settings.info.title') }}</h1> -->
      </header>

      <section class="settings__section">
        
        <div class="settings__info-links">
        
          <!-- Link to github repository -->
          <p class="settings__info-text">
            <a
              class="settings__info-inline-link"
              :href="REPOSITORY_URL"
              :title="REPOSITORY_URL"
              @click.prevent="openExternalUrl(REPOSITORY_URL)"
            >
              {{ t('settings.info.github') }}
              <svg class="settings__info-link-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/>
              </svg>
            </a>
          </p>

          <!-- yane's own license, and the third-party licenses, which have to come with the
             app (see Licenses.vue). -->
          <RouterLink to="/preferences/license" class="settings__info-link">{{ t('settings.info.license') }}</RouterLink>
          <RouterLink to="/preferences/licenses" class="settings__info-link">{{ t('settings.info.licenses') }}</RouterLink>
        </div>

        <p class="settings__info-text">{{ t('settings.info.version', { version: appVersion }) }}</p>

        <!-- Looks for a newer release now, also while the check at startup is off (in
             App-Settings). -->
        <div class="settings__update-check">
          <button
            type="button"
            class="theme-button"
            :disabled="checkingForUpdates"
            @click="updatesStore.checkNow"
          >
            {{ t('settings.updates.checkNow') }}
          </button>

          <!-- Always there, so screen readers read out the result when it appears. -->
          <p class="settings__info-text" role="status">
            <template v-if="checkingForUpdates">{{ t('settings.updates.checking') }}</template>
            <template v-else-if="updateResult?.kind === 'current'">{{ t('settings.updates.current') }}</template>
            <template v-else-if="updateResult?.kind === 'failed'">{{ t('settings.updates.failed') }}</template>
            <template v-else-if="updateResult?.kind === 'available'">
              {{ t('updates.available') }}
              <a
                class="settings__info-inline-link"
                :href="LATEST_RELEASE_URL"
                :title="LATEST_RELEASE_URL"
                @click.prevent="openExternalUrl(LATEST_RELEASE_URL)"
              >
                {{ t('updates.openRelease') }}
                <svg class="settings__info-link-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/>
                </svg>
              </a>
            </template>
          </p>
        </div>
        
      </section>

    </div>
  </main>
</template>

<style scoped>
* {
  box-sizing: border-box;
}

/* ------------------------------------------------------------------------------------
Layout (the same as the home page, see Home.vue)
------------------------------------------------------------------------------------ */

.settings {
  width: 100%;
  min-width: 0;    /* VERY important for overflow */

  /* Scroll like the note editor (EditFile.vue): fill the pane when short, grow past
     it when long, and let .main-content (PageWithSidebar.vue) do the scrolling so
     its scrollbar is used. flex-shrink: 0 stops .main-content's flex column from
     squeezing this back to the pane's height. */
  min-height: 100%;
  flex-shrink: 0;

  padding: 0 var(--page-gutter) 80px;

  /* The editors' page color. The rounded top-left corner comes from .main-content
     (PageWithSidebar.vue), which clips this background to it. */
  background: var(--app-page-background);
  color: var(--app-text-color);
}

/* Keep the scrollbar's space on the short tabs too. Without it the centred column,
   and the tabs with it, would jump sideways on every switch. */
:global(.main-content:has(> .settings)) {
  scrollbar-gutter: stable;
}

/* Across the whole page, over its side padding, so nothing shows beside the tabs while
   the page scrolls under them. */
.settings__tabs {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0 calc(-1 * var(--page-gutter));
  padding: 14px var(--page-gutter) 10px;
  background: var(--app-page-background);
}

/* In line with the column below. */
.settings__tabs-inner {
  max-width: 760px;
  margin: 0 auto;
}

.settings__inner {
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 48px;
}

/* With the tabs above, the title sits about where the home page's first title does. */
.settings__header {
  padding-top: 14px;
}

.settings__title {
  margin: 0;
  font-size: var(--font-size-3xl);
  font-weight: 700;
  color: var(--app-text-color);
}

.settings__info-text {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 400;
  line-height: 1.6;
  color: var(--app-hint-text-color);
}

/* "License" and "Open source licenses" in Info, one under the other. */
.settings__info-links {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.settings__info-link {
  align-self: flex-start;
  font-size: var(--font-size-lg);
  line-height: 1.6;
  color: var(--settings-info-link-text-color);
  text-decoration: none;
}

.settings__info-link:hover {
  text-decoration: underline;
}

/* "GitHub" in Info and "Open release" in Updates: links with an "opens outside the app"
   icon after the text. */
.settings__info-inline-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--settings-info-link-text-color);
  text-decoration: none;
}

.settings__info-link-icon {
  width: 1em;
  height: 1em;
  flex-shrink: 0;
  fill: currentColor;
}

.settings__info-inline-link:hover {
  text-decoration: underline;
}

/* ------------------------------------------------------------------------------------
Sections: a title with a divider line below it, and the section's content (the same as
the templates page, see Templates.vue)
------------------------------------------------------------------------------------ */

.settings__section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.settings__section-title {
  margin: 0;
  padding-bottom: 12px;
  border-bottom: var(--page-section-divider-border);
  font-size: var(--font-size-2xl);
  font-weight: 700;
  color: var(--app-text-color);
}

/* ------------------------------------------------------------------------------------
Controls
------------------------------------------------------------------------------------ */

/* A switcher: as wide as its options need, not the whole column. */
.settings__segment {
  align-self: flex-start;
}

/* "Check for updates", with what the check found next to it. */
.settings__update-check {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

/* The theme buttons, in a row. */
.theme-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

/* Same background, padding and corner rounding as the editor's bubble menu
   (see EditorBubbleMenu.vue), using the same theme variables and fallbacks. */
.theme-button {
  position: relative; /* anchors the hover bridge below */
  padding: 10px;
  border: 0;
  border-radius: var(--radius-lg);
  background: var(--settings-theme-button-background);
  color: var(--settings-theme-button-text-color);
  font-size: var(--font-size-md);
  cursor: pointer;

  /* Ease the hover in/out instead of snapping, as in the bubble menu. */
  transition-property: color, box-shadow, transform;
  transition-duration: var(--transition-duration);
  transition-timing-function: var(--transition-timing-function);
}

/* The bubble menu's hover (brighter text, its shadow), but lifted up instead of
   nudged sideways, and with the background left as it is. */
.theme-button:disabled {
  opacity: 0.5;
  cursor: default;
  pointer-events: none;
}

.theme-button:hover {
  color: var(--settings-theme-button-text-color-hover);
  box-shadow: var(--settings-theme-button-shadow-hover);
  transform: translateY(calc(-1 * var(--settings-theme-button-offset-hover)));
}

/* Fills the 2px gap the lift opens under the button, so a cursor on its bottom
   edge doesn't fall off it and make the hover flicker. */
.theme-button:hover::after {
  content: '';
  position: absolute;
  inset: 100% 0 -2px;
}

/* "Open themes folder" outside the desktop app. */
.theme-button:disabled {
  opacity: 0.5;
  cursor: default;
}

.theme-button:disabled:hover {
  color: var(--settings-theme-button-text-color);
  box-shadow: none;
  transform: none;
}

/* The theme cards: as many columns as fit, each at least 150px wide. */
.theme-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 12px;
}

/* The chosen theme's details: version and author, its description, its link. */
.theme-details {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.theme-details__meta,
.theme-details__description {
  margin: 0;
  font-size: var(--font-size-lg);
  line-height: 1.6;
  overflow-wrap: anywhere; /* a long name or address wraps instead of widening the page */
}

.theme-details__meta {
  color: var(--app-hint-text-color);
}

.theme-details__description {
  color: var(--app-text-color);
}

.theme-details__url {
  max-width: 100%;
  font-size: var(--font-size-md);
  color: var(--settings-theme-details-link-text-color);
  text-decoration: none;
  overflow-wrap: anywhere;
}

.theme-details__url:hover {
  text-decoration: underline;
}

/* ------------------------------------------------------------------------------------
Fields (the same as the welcome page's, see CreateWorkspaceCard.vue)
------------------------------------------------------------------------------------ */

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field__input {
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  /* border: 1px solid rgb(255 255 255 / 10%); */
  border: none;
  border-radius: var(--input-radius);
  background: var(--input-background);
  color: var(--input-text-color);
  font: inherit;
  font-size: var(--font-size-md);
}

.field__input:focus {
  outline: none;
}

.field__input:disabled {
  opacity: 0.5;
}

.field__error {
  /* margin: 4px 0 0; */
  margin-top: 2px;
  margin-bottom: 10px;
  font-size: var(--font-size-sm);
  color: var(--input-hint-text-color);
  font-style: italic;
}

.field__error {
  color: var(--input-error-text-color);
}
</style>