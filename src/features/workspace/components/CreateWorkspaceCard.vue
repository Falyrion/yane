<script setup lang="ts">
  import { computed, onMounted, ref, watch } from 'vue';
  import { useRootPathStore } from '@/features/workspace/stores/rootPathStore';
  import { pathSeparator } from '@/features/workspace/model/workspaceConfig';
  import WorkspaceAlert from '@/features/workspace/components/WorkspaceAlert.vue';
  import { locationRiskTitle, type LocationRisk } from '@/features/workspace/model/workspaceLocation';
  import { isTauri } from '@/shared/platform';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  // `route` is the page to open in the new workspace.
  const emit = defineEmits<{ created: [route: string] }>()

  const rootPathStore = useRootPathStore()
  const tauri = isTauri()

  const name = ref(t('workspace.create.defaultName'))
  // The folder the workspace folder goes in. Starts at Documents.
  const parent = ref('')
  const error = ref<string | null>(null)
  const busy = ref(false)

  onMounted(async () => {
    try {
      parent.value = await rootPathStore.defaultParent()
    } catch (err) {
      console.error('[workspace] failed to find the Documents folder:', err)
    }
  })

  // The folder that "Create workspace" will make, shown under the location.
  const target = computed(() => {
    const trimmed = name.value.trim()
    if (!parent.value || !trimmed) return null
    const sep = pathSeparator(parent.value)
    return parent.value.endsWith(sep) ? parent.value + trimmed : parent.value + sep + trimmed
  })

  // Whether the location is a risky place for a workspace (synced by a cloud service, or
  // on a network drive). Only a warning: the workspace can still be created there.
  const risk = ref<LocationRisk | null>(null)
  watch(parent, async (folder) => {
    const found = await rootPathStore.folderRisk(folder)
    if (parent.value === folder) risk.value = found
  })

  async function changeLocation() {
    try {
      const picked = await rootPathStore.pickFolder(t('workspace.create.pickerTitle'), parent.value)
      if (picked) parent.value = picked
    } catch (err) {
      console.error('[workspace] failed to pick a location:', err)
    }
  }

  async function submit() {
    if (busy.value) return
    busy.value = true
    error.value = null
    try {
      const outcome = await rootPathStore.create(parent.value, name.value)
      if (outcome.kind === 'error') error.value = outcome.message
      else emit('created', outcome.route)
    } catch (err) {
      console.error('[workspace] failed to create workspace:', err)
      error.value = t('workspace.create.failed', { error: String(err) })
    } finally {
      busy.value = false
    }
  }
</script>

<template>
  <form class="welcome-card" @submit.prevent="submit">
    <div class="welcome-card__head">
      <h2 class="welcome-card__title">
        <svg class="welcome-card__icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="M560-320h80v-80h80v-80h-80v-80h-80v80h-80v80h80v80ZM160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h240l80 80h320q33 0 56.5 23.5T880-640v400q0 33-23.5 56.5T800-160H160Zm0-80h640v-400H447l-80-80H160v480Zm0 0v-480 480Z"/></svg>
        {{ t('workspace.create.title') }}
      </h2>
      <p class="welcome-card__text">{{ t('workspace.create.text') }}</p>
    </div>

    <div class="field">
      <label for="workspace-name" class="field__label">{{ t('workspace.create.name') }}</label>
      <input id="workspace-name" v-model="name" class="field__input" type="text" maxlength="100" autocomplete="off" spellcheck="false" />
    </div>

    <div class="field">
      <span id="workspace-location-label" class="field__label">{{ t('workspace.create.location') }}</span>
      <div class="field__row">
        <!-- Display only: the button changes the location. -->
        <div class="field__input field__input--readonly" aria-labelledby="workspace-location-label" :title="parent || undefined">
          {{ parent || t('workspace.create.noLocation') }}
        </div>
        <button type="button" class="welcome-button" :disabled="!tauri || busy" @click="changeLocation">
          {{ t('workspace.create.changeLocation') }}
        </button>
      </div>
      <i18n-t v-if="target" keypath="workspace.create.targetHint" tag="p" class="field__hint">
        <template #path><span class="field__path">{{ target }}</span></template>
      </i18n-t>
    </div>

    <WorkspaceAlert v-if="risk">
      <p><strong>{{ locationRiskTitle(risk) }}</strong></p>
      <p>{{ t('workspace.location.why') }} {{ t('workspace.location.createAdvice') }}</p>
    </WorkspaceAlert>

    <WorkspaceAlert v-if="error">
      <p>{{ error }}</p>
    </WorkspaceAlert>

    <button type="submit" class="welcome-button welcome-button--primary" :disabled="!tauri || busy">
      {{ busy ? t('workspace.create.creating') : t('workspace.create.submit') }}
    </button>
  </form>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  .welcome-card {
    margin: 0;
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

  /* ------------------------------------------------------------------------------------
  Fields
  ------------------------------------------------------------------------------------ */

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field__label {
    font-size: var(--font-size-sm);
    font-weight: 600;
    color: var(--input-label-text-color);
  }

  .field__row {
    display: flex;
    gap: 8px;
  }

  /* The location takes the row's width next to its button. */
  .field__row .field__input {
    flex: 1;
  }

  .field__input {
    min-width: 0;
    height: 38px;
    padding: 0 12px;
    border: 1px solid var(--input-border-color);
    border-radius: var(--input-radius);
    background: var(--input-background);
    color: var(--input-text-color);
    font: inherit;
    font-size: var(--font-size-md);
  }

  .field__input:focus {
    outline: none;
  }

  /* The location: looks like a field, but can't be clicked, focused or selected.
     One line, cut off with "…" when the path is long. */
  .field__input--readonly {
    line-height: 36px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    background: var(--input-background-disabled);
    color: var(--input-text-color-disabled);
    cursor: default;
    user-select: none;
  }

  .field__hint {
    margin: 2px 0 0;
    font-size: var(--font-size-sm);
    color: var(--input-hint-text-color);
    overflow-wrap: anywhere;
  }

  .field__path {
    /* color: #b0b0b0; */
    font-style: italic;
    /* font-weight: bold; */
  }

  /* ------------------------------------------------------------------------------------
  Buttons
  ------------------------------------------------------------------------------------ */

  .welcome-button {
    flex: none;
    height: 38px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--button-radius);
    background: var(--button-quiet-background);
    color: var(--button-quiet-text-color);
    font: inherit;
    font-size: var(--font-size-md);
    cursor: pointer;
    transition-property: background-color, filter;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .welcome-button:hover:not(:disabled) {
    background: var(--button-quiet-background-hover);
  }

  .welcome-button--primary {
    align-self: flex-start;
    height: 40px;
    padding: 0 18px;
    border-radius: var(--radius-lg);
    background: var(--button-primary-background);
    color: var(--button-primary-text-color);
    font-weight: 600;
  }

  .welcome-button--primary:hover:not(:disabled) {
    background: var(--button-primary-background-hover);
    filter: brightness(1.15);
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
