<script setup lang="ts">
  import { ref } from 'vue';
  import { useRootPathStore } from '@/features/workspace/stores/rootPathStore';
  import WorkspaceAlert from '@/features/workspace/components/WorkspaceAlert.vue';
  import { problemMessage } from '@/features/workspace/model/workspaceProblem';
  import { isTauri } from '@/shared/platform';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  const emit = defineEmits<{ opened: [] }>()

  const rootPathStore = useRootPathStore()
  const tauri = isTauri()

  // The picked folder's name when it wasn't a workspace, or another error message.
  const notWorkspace = ref<string | null>(null)
  const error = ref<string | null>(null)
  // The picked workspace when it couldn't be opened, and why.
  const unavailable = ref<{ folder: string; message: string } | null>(null)
  const busy = ref(false)

  // Pick a folder. A workspace opens; anything else leaves this page as it is and
  // shows why in the card.
  async function openFolder() {
    if (busy.value) return
    busy.value = true
    try {
      const outcome = await rootPathStore.openExisting()
      if (outcome.kind === 'cancelled') return
      notWorkspace.value = null
      error.value = null
      unavailable.value = null
      if (outcome.kind === 'opened') emit('opened')
      else if (outcome.kind === 'not-a-workspace') notWorkspace.value = outcome.folder
      // The welcome page's notice shows it, with the backup to restore.
      else if (outcome.kind === 'damaged') return
      else unavailable.value = { folder: outcome.folder, message: problemMessage(outcome.problem) }
    } catch (err) {
      console.error('[workspace] failed to open workspace:', err)
      notWorkspace.value = null
      unavailable.value = null
      error.value = t('workspace.openFailed', { error: String(err) })
    } finally {
      busy.value = false
    }
  }
</script>

<template>
  <div class="welcome-card">
    <div class="welcome-card__head">

      <!-- ------------------------------------------------------------------
      Description
      ------------------------------------------------------------------- -->

      <h2 class="welcome-card__title">
        <svg class="welcome-card__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h240l80 80h320q33 0 56.5 23.5T880-640H447l-80-80H160v480l96-320h684L837-217q-8 26-29.5 41.5T760-160H160Zm84-80h516l72-240H316l-72 240Zm0 0 72-240-72 240Zm-84-400v-80 80Z"/></svg>
        {{ t('workspace.open.title') }}
      </h2>
      <p class="welcome-card__text">
        {{ t('workspace.open.text') }}
      </p>
    </div>

    <!-- ------------------------------------------------------------------
    Alert
    ------------------------------------------------------------------- -->

    <WorkspaceAlert v-if="notWorkspace">
      <!-- <p>
        <strong>{{ notWorkspace }}</strong> isn't a workspace. A workspace folder has a
        <code class="welcome-card__code">.yane</code> folder inside. Try creating a new workspace instead.
      </p> -->
      <i18n-t keypath="workspace.open.notWorkspace" tag="p">
        <template #folder><strong>{{ notWorkspace }}</strong></template>
      </i18n-t>
    </WorkspaceAlert>

    <WorkspaceAlert v-if="unavailable">
      <p><strong>{{ t('workspace.problem.title', { name: unavailable.folder }) }}</strong></p>
      <p>{{ unavailable.message }}</p>
    </WorkspaceAlert>

    <WorkspaceAlert v-if="error">
      <p>{{ error }}</p>
    </WorkspaceAlert>

    <!-- ------------------------------------------------------------------
    Button
    ------------------------------------------------------------------- -->

    <button type="button" class="welcome-button" :disabled="!tauri || busy" @click="openFolder">
      {{ t('workspace.open.submit') }}
    </button>

  </div>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  .welcome-card {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding: 24px;
    border-radius: var(--card-radius);
    background: var(--card-background);
  }

  .welcome-card__head {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .welcome-card__title {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: var(--font-size-lg);
    font-weight: 700;
    color: var(--card-title-text-color);
  }

  .welcome-card__icon {
    flex: none;
    width: 20px;
    height: 20px;
    color: var(--card-icon-color);
  }

  .welcome-card__text {
    margin: 0;
    font-size: var(--font-size-md);
    line-height: 1.5;
    color: var(--card-text-color);
  }

  .welcome-card__code {
    font-family: var(--welcome-path-font-family);
    font-size: var(--font-size-sm);
    color: var(--welcome-path-text-color);
  }

  .welcome-button {
    align-self: flex-start;
    height: 40px;
    padding: 0 18px;
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--button-quiet-background);
    color: var(--button-quiet-text-color);
    font: inherit;
    font-size: var(--font-size-md);
    font-weight: 600;
    cursor: pointer;
    transition-property: background-color;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .welcome-button:hover:not(:disabled) {
    background: var(--button-quiet-background-hover);
  }

  .welcome-button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .welcome-button:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }
</style>
