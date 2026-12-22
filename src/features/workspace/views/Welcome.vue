<script setup lang="ts">
  import { computed, ref } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useRouter } from 'vue-router';
  import { useRootPathStore } from '@/features/workspace/stores/rootPathStore';
  import CreateWorkspaceCard from '@/features/workspace/components/CreateWorkspaceCard.vue';
  import OpenWorkspaceCard from '@/features/workspace/components/OpenWorkspaceCard.vue';
  import WorkspaceAlert from '@/features/workspace/components/WorkspaceAlert.vue';
  import type { WorkspaceEntry } from '@/features/workspace/model/workspaceConfig';
  import { problemMessage } from '@/features/workspace/model/workspaceProblem';
  import { isTauri } from '@/shared/platform';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  // ---------------------------------------------------------------------------
  // The welcome page
  // ---------------------------------------------------------------------------
  // Shown at startup when no workspace is active (first start, or the saved one is
  // gone) and from "Add workspace" in the sidebar's workspace switcher. Two views:
  //  - "start": create a new workspace or open an existing one, as on the first
  //    start. Also what "Add workspace" shows;
  //  - "list":  the remembered workspaces, plus tiles leading to create / open.

  const router = useRouter()
  const rootPathStore = useRootPathStore()
  const { path, workspaces, missing, unavailable, activeName } = storeToRefs(rootPathStore)
  const tauri = isTauri()

  // The view is picked once, when the page opens, so it can't change under the user
  // while a workspace is being created or opened (creating one adds it to the list).
  // The list view is for a startup without an active workspace but with remembered
  // ones, and for a remembered workspace that went missing.
  const view = ref<'start' | 'list'>(
    missing.value !== null || unavailable.value !== null || (path.value === null && workspaces.value.length > 0) ? 'list' : 'start',
  )
  // Whether the start view was opened from the list view, which shows a link back.
  const fromList = ref(false)

  // The workspaces to offer under "Recent workspaces": all remembered ones except
  // the missing or unavailable one, which the notice above the list is about.
  const recentWorkspaces = computed(() =>
    workspaces.value.filter((workspace) =>
      workspace.path !== missing.value?.path && workspace.path !== unavailable.value?.workspace.path),
  )

  // With no workspace left to list (all removed, or only the missing one), only the
  // start view makes sense.
  const startView = computed(() => view.value === 'start' || recentWorkspaces.value.length === 0)

  function showStart() {
    view.value = 'start'
    fromList.value = true
  }

  function showList() {
    view.value = 'list'
    fromList.value = false
  }

  // A workspace is active now: show it. A new workspace opens the page it was
  // created with (`route`), any other its most recent page or the home page.
  function done(route?: string) {
    router.push(route ?? rootPathStore.startRoute())
  }

  const busy = ref(false)

  // ---------------------------------------------------------------------------
  // Recent workspaces
  // ---------------------------------------------------------------------------

  // Open a remembered workspace. A folder that's gone shows the missing notice
  // instead (rootPathStore.switchTo sets it).
  async function openRecent(workspace: WorkspaceEntry) {
    if (busy.value) return
    if (workspace.path === path.value) return done()
    busy.value = true
    try {
      if (await rootPathStore.switchTo(workspace.path)) done()
    } catch (err) {
      console.error('[workspace] failed to switch workspace:', err)
    } finally {
      busy.value = false
    }
  }

  // ---------------------------------------------------------------------------
  // Missing workspace notice
  // ---------------------------------------------------------------------------

  // Why "Find it…" didn't open anything: the picked folder's name, or an error.
  const findProblem = ref<string | null>(null)

  async function findMissing() {
    if (busy.value) return
    busy.value = true
    findProblem.value = null
    try {
      const outcome = await rootPathStore.findMissing()
      if (outcome.kind === 'opened') done()
      else if (outcome.kind === 'not-a-workspace') findProblem.value = t('workspace.open.notWorkspace', { folder: outcome.folder })
      else if (outcome.kind === 'unavailable') findProblem.value = problemMessage(outcome.problem)
    } catch (err) {
      console.error('[workspace] failed to find workspace:', err)
      findProblem.value = t('workspace.openFailed', { error: String(err) })
    } finally {
      busy.value = false
    }
  }

  async function removeMissing() {
    if (!missing.value) return
    findProblem.value = null
    try {
      await rootPathStore.remove(missing.value.path)
    } catch (err) {
      console.error('[workspace] failed to remove workspace:', err)
    }
  }

  // ---------------------------------------------------------------------------
  // Unavailable workspace notice
  // ---------------------------------------------------------------------------

  // Why "Restore backup" didn't work.
  const restoreProblem = ref<string | null>(null)

  // Whether the notice offers to restore a backup: the database is damaged and a backup
  // can take its place.
  const restorable = computed(() => unavailable.value?.problem.code === 'damaged' && unavailable.value.problem.backup !== null)

  async function restoreUnavailable() {
    if (busy.value || !restorable.value) return
    busy.value = true
    restoreProblem.value = null
    try {
      const outcome = await rootPathStore.restoreBackup()
      if (outcome.kind === 'opened') done()
      else if (outcome.kind === 'error') restoreProblem.value = outcome.message
    } catch (err) {
      console.error('[workspace] failed to restore the backup:', err)
      restoreProblem.value = t('workspace.restoreFailed', { error: String(err) })
    } finally {
      busy.value = false
    }
  }

  // "Try again": once it's closed elsewhere, say. Still failing updates the notice.
  async function retryUnavailable() {
    if (busy.value || !unavailable.value) return
    busy.value = true
    restoreProblem.value = null
    try {
      if (await rootPathStore.switchTo(unavailable.value.workspace.path)) done()
    } catch (err) {
      console.error('[workspace] failed to open workspace:', err)
    } finally {
      busy.value = false
    }
  }

  async function removeUnavailable() {
    if (!unavailable.value) return
    restoreProblem.value = null
    try {
      await rootPathStore.remove(unavailable.value.workspace.path)
    } catch (err) {
      console.error('[workspace] failed to remove workspace:', err)
    }
  }

  // ---------------------------------------------------------------------------
  // "Open an existing workspace" tile (list view)
  // ---------------------------------------------------------------------------

  const openProblem = ref<string | null>(null)

  async function openFromTile() {
    if (busy.value) return
    busy.value = true
    try {
      const outcome = await rootPathStore.openExisting()
      if (outcome.kind === 'cancelled') return
      openProblem.value = null
      if (outcome.kind === 'opened') done()
      else if (outcome.kind !== 'damaged') openProblem.value = outcome.folder
    } catch (err) {
      console.error('[workspace] failed to open workspace:', err)
    } finally {
      busy.value = false
    }
  }
</script>

<template>
  <main class="welcome">
    <div class="welcome__inner">

      <!-- ------------------------------------------------------------------
      Back buttons
      ------------------------------------------------------------------- -->

      <!-- Back to the open workspace (when the page came from the switcher), and
           back to the list view (when the start view was opened from it) -->
      <nav v-if="path || (startView && fromList && recentWorkspaces.length)" class="welcome__nav">

        <RouterLink v-if="path" to="/" class="welcome__back">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="m313-440 224 224-57 56-320-320 320-320 57 56-224 224h487v80H313Z"/></svg>
          {{ t('workspace.welcome.back') }}
        </RouterLink>

        <button v-if="startView && fromList && recentWorkspaces.length" type="button" class="welcome__back" @click="showList">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="m313-440 224 224-57 56-320-320 320-320 57 56-224 224h487v80H313Z"/></svg>
          {{ t('workspace.welcome.allWorkspaces') }}
        </button>
        
      </nav>

      <!-- ------------------------------------------------------------------
      Intro section
      ------------------------------------------------------------------- -->

      <section class="welcome__intro">

        <!-- <h1 class="welcome__title">
          {{ startView ? 'Let\'s get started' : 'Welcome back' }}
        </h1> -->

        <h1 v-if="startView && !workspaces.length" class="welcome__title">
          {{ t('workspace.welcome.title') }}
        </h1>

        <p v-if="startView && !workspaces.length" class="welcome__text">
          {{ t('workspace.welcome.text') }}
        </p>

        <p v-if="!tauri" class="welcome__text">
          {{ t('workspace.welcome.desktopOnly') }}
        </p>

        <!-- ----------------------------------------------------------------
        Alert if a remembered workspace whose folder is gone
        ----------------------------------------------------------------- -->

        <WorkspaceAlert v-if="missing">
          <p><strong>{{ t('workspace.welcome.missingTitle', { name: missing.name }) }}</strong></p>
          <i18n-t keypath="workspace.welcome.missingText" tag="p">
            <template #path><span class="welcome__path">{{ missing.path }}</span></template>
          </i18n-t>
          <p v-if="findProblem">{{ findProblem }}</p>
          <template #actions>
            <button type="button" class="welcome-button" :disabled="!tauri || busy" @click="findMissing">{{ t('workspace.welcome.find') }}</button>
            <button type="button" class="welcome-button welcome-button--quiet" @click="removeMissing">{{ t('workspace.welcome.remove') }}</button>
          </template>
        </WorkspaceAlert>

        <!-- ----------------------------------------------------------------
        Alert if a remembered workspace couldn't be opened
        ----------------------------------------------------------------- -->

        <WorkspaceAlert v-if="unavailable">
          <p><strong>{{ t('workspace.problem.title', { name: unavailable.workspace.name }) }}</strong></p>
          <p>{{ problemMessage(unavailable.problem) }}</p>
          <p v-if="restoreProblem">{{ restoreProblem }}</p>
          <template #actions>
            <button v-if="restorable" type="button" class="welcome-button" :disabled="busy" @click="restoreUnavailable">{{ t('workspace.welcome.restore') }}</button>
            <button type="button" class="welcome-button" :class="{ 'welcome-button--quiet': restorable }" :disabled="busy" @click="retryUnavailable">{{ t('workspace.welcome.retry') }}</button>
            <button type="button" class="welcome-button welcome-button--quiet" @click="removeUnavailable">{{ t('workspace.welcome.remove') }}</button>
          </template>
        </WorkspaceAlert>

      </section>

      <!-- ------------------------------------------------------------------
      Sextion with "create workspace" and "open workspace" cards
      ------------------------------------------------------------------- -->

      <template v-if="startView">
        <CreateWorkspaceCard @created="done" />
        <OpenWorkspaceCard @opened="done" />
      </template>

      <!-- ------------------------------------------------------------------
      List view: remembered workspaces, then create / open
      ------------------------------------------------------------------- -->

      <template v-else>
        <section class="welcome__section">
          <h2 class="welcome__section-title">{{ t('workspace.welcome.otherWorkspaces') }}</h2>

          <ul class="workspace-list">
            <li v-for="workspace in recentWorkspaces" :key="workspace.path">
              <button type="button" class="workspace-list__row" :disabled="busy" @click="openRecent(workspace)">
                <span class="workspace-list__text">
                  <span class="workspace-list__name">
                    {{ workspace.name }}
                    <span v-if="workspace.path === path" class="workspace-list__tag">{{ t('workspace.welcome.currentlyOpen') }}</span>
                  </span>
                  <span class="workspace-list__path">{{ workspace.path }}</span>
                </span>
                <svg class="workspace-list__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
              </button>
            </li>
          </ul>
        </section>

        <section class="welcome__section">
          <h2 class="welcome__section-title">{{ t('workspace.welcome.addNew') }}</h2>

          <CreateWorkspaceCard @created="done" />
          <OpenWorkspaceCard @opened="done" />

        </section>
      </template>

    </div>
  </main>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  /* ------------------------------------------------------------------------------------
  Layout
  ------------------------------------------------------------------------------------ */

  /* The page sits straight in the app body (no sidebar), so it scrolls itself. */
  .welcome {
    height: 100%;
    overflow-y: auto;
    padding: 96px var(--page-gutter) 80px;
    background: var(--app-page-background);
    color: var(--app-text-color);
  }

  /* Same scrollbar as the page area next to the sidebar (PageWithSidebar.vue). */
  .welcome::-webkit-scrollbar {
    width: 15px;
  }

  .welcome::-webkit-scrollbar-track {
    background: transparent;
  }

  .welcome::-webkit-scrollbar-thumb {
    background: var(--scrollbar-thumb-background);
    border-radius: var(--radius-2xl);
    border: 2px solid transparent;
    background-clip: content-box;
  }

  .welcome::-webkit-scrollbar-thumb:hover {
    background: var(--scrollbar-thumb-background-hover);
    background-clip: content-box;
  }

  .welcome__inner {
    max-width: 760px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 40px;
  }

  .welcome__nav {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: -16px;
  }

  .welcome__back {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px 4px 4px;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--app-hint-text-color);
    font: inherit;
    font-size: var(--font-size-md);
    text-decoration: none;
    cursor: pointer;
    transition-property: background-color, color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .welcome__back:hover {
    background: var(--welcome-back-button-background-hover);
    color: var(--app-text-color);
  }

  .welcome__back svg {
    width: 18px;
    height: 18px;
  }

  .welcome__intro {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .welcome__title {
    margin: 0;
    font-size: var(--font-size-3xl);
    font-weight: 700;
    color: var(--app-text-color);
  }

  .welcome__text {
    margin: 0;
    max-width: 560px;
    font-size: var(--font-size-lg);
    line-height: 1.6;
    color: var(--app-hint-text-color);
  }

  .welcome__path {
    color: var(--app-text-color);
    overflow-wrap: anywhere;
  }

  .welcome__code {
    font-family: var(--welcome-path-font-family);
    font-size: var(--font-size-sm);
    color: var(--welcome-path-text-color);
  }

  /* ------------------------------------------------------------------------------------
  Sections: a divider line, a title and the section's content (as on Home)
  ------------------------------------------------------------------------------------ */

  .welcome__section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 24px;
    border-top: var(--page-section-divider-border);
  }

  .welcome__section-title {
    margin: 0 0 4px;
    font-size: var(--font-size-2xl);
    font-weight: 700;
    color: var(--app-text-color);
  }

  /* ------------------------------------------------------------------------------------
  Recent workspaces
  ------------------------------------------------------------------------------------ */

  .workspace-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .workspace-list__row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 12px;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition-property: background-color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .workspace-list__row:hover:not(:disabled) {
    background: var(--welcome-workspace-row-background-hover);
  }

  .workspace-list__row:disabled {
    cursor: default;
  }

  .workspace-list__row:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }

  .workspace-list__text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .workspace-list__name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--font-size-lg);
    font-weight: 600;
    color: var(--app-text-color);
  }

  .workspace-list__tag {
    padding: 1px 7px;
    border-radius: var(--radius-sm);
    background: var(--tag-background);
    color: var(--tag-text-color);
    font-size: var(--font-size-2xs);
    font-weight: 600;
  }

  .workspace-list__path {
    font-size: var(--font-size-sm);
    color: var(--app-hint-text-color);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .workspace-list__chevron {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--app-hint-text-color);
  }

  /* ------------------------------------------------------------------------------------
  Create / open tiles
  ------------------------------------------------------------------------------------ */

  .welcome__tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr));
    gap: 16px;
  }

  .welcome-tile {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 18px 20px;
    border: 0;
    border-radius: var(--card-radius);
    background: var(--card-background);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition-property: background-color, transform;
    transition-duration: var(--card-transition-duration);
    transition-timing-function: var(--card-transition-timing-function);
  }

  /* Same lift as the home page's cards. */
  .welcome-tile:hover:not(:disabled) {
    background: var(--card-background-hover);
    transform: translateY(calc(-1 * var(--card-offset-hover)));
  }

  .welcome-tile:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .welcome-tile:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }

  .welcome-tile__icon {
    flex: none;
    width: 22px;
    height: 22px;
    color: var(--card-icon-color);
  }

  .welcome-tile__text {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .welcome-tile__name {
    font-size: var(--font-size-lg);
    font-weight: 700;
    color: var(--card-title-text-color);
  }

  .welcome-tile__hint {
    font-size: var(--font-size-md);
    line-height: 1.5;
    color: var(--card-text-color);
  }

  /* ------------------------------------------------------------------------------------
  Buttons in the missing-workspace notice
  ------------------------------------------------------------------------------------ */

  .welcome-button {
    height: 34px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--button-radius);
    background: var(--button-quiet-background);
    color: var(--button-quiet-text-color);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: 600;
    cursor: pointer;
    transition-property: background-color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .welcome-button:hover:not(:disabled) {
    background: var(--button-quiet-background-hover);
  }

  .welcome-button--quiet {
    background: transparent;
    color: var(--button-ghost-text-color);
    font-weight: 400;
  }

  .welcome-button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
