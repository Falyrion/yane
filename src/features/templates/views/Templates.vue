<script setup lang="ts">
  import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
  import { useRouter } from 'vue-router';
  import { useI18n } from 'vue-i18n';
  import { openAppFolder, watchAppFolder } from '@/features/workspace';
  import { isTauri } from '@/shared/platform';
  import TemplateCards from '../components/TemplateCards.vue';
  import { BUILT_IN_TEMPLATES } from '../builtInTemplates';
  import { addPageFromTemplate, type PageTemplate } from '../pageTemplate';
  import { readWorkspaceTemplates } from '../workspaceTemplates';

  const { t } = useI18n();
  const router = useRouter()

  // -----------------------------------------------------------------------
  // Making a page
  // -----------------------------------------------------------------------

  // Whether a page is being made. The buttons are off until it has opened, so a
  // double click doesn't make two pages.
  const creating = ref(false)

  // The template no page could be made from, to say so below its cards.
  const failed = shallowRef<PageTemplate | null>(null)

  // Add a page with the template's content at the tree root and open it in the editor.
  async function createPage(template: PageTemplate) {
    if (creating.value) return
    creating.value = true
    failed.value = null
    try {
      const node = await addPageFromTemplate(template)
      if (node) await router.push(`/edit-file/${node.uuid}`)
      else failed.value = template
    } finally {
      creating.value = false
    }
  }

  // -----------------------------------------------------------------------
  // Custom templates
  // -----------------------------------------------------------------------

  const workspaceTemplates = shallowRef<PageTemplate[]>([])

  // Only the latest read of the folder is used, so a slow one can't overwrite a newer list.
  let lastRead = 0
  async function refresh() {
    const read = ++lastRead
    const templates = await readWorkspaceTemplates()
    if (read === lastRead) workspaceTemplates.value = templates
  }

  // The folder is watched while this page is open, so a template put into it shows up
  // right away.
  let stopWatching: (() => void) | null = null
  let unmounted = false
  onMounted(async () => {
    void refresh()
    try {
      const stop = await watchAppFolder('templates', () => void refresh())
      if (unmounted) stop()
      else stopWatching = stop
    } catch (err) {
      console.warn('[templates] the templates folder is not watched:', err)
    }
  })
  onUnmounted(() => {
    unmounted = true
    stopWatching?.()
  })

  const folderError = ref<string | null>(null)

  async function openFolder() {
    folderError.value = null
    try {
      await openAppFolder('templates')
    } catch (err) {
      console.error('[templates] failed to open the templates folder:', err)
      folderError.value = t('templates.custom.openFolderFailed', { error: String(err) })
    }
  }
</script>

<template>
  <div class="templates">
    <div class="templates__inner">
      <section class="templates__section">
        <h1 class="templates__title">{{ t('templates.title') }}</h1>
        <p class="templates__text">{{ t('templates.text') }}</p>
      </section>

      <!-- ------------------------------------------------------------------
      Built-in templates
      ------------------------------------------------------------------- -->

      <section class="templates__section">
        <h2 class="templates__section-title">{{ t('templates.builtIn.title') }}</h2>

        <TemplateCards :templates="BUILT_IN_TEMPLATES" :disabled="creating" @pick="createPage" />
        <p v-if="failed && BUILT_IN_TEMPLATES.includes(failed)" class="templates__error" role="alert">
          {{ t('templates.createFailed', { title: failed.meta.title || t('common.untitled') }) }}
        </p>
      </section>

      <!-- ------------------------------------------------------------------
      Custom templates (the workspace's .yane/templates folder)
      ------------------------------------------------------------------- -->

      <section class="templates__section">
        <h2 class="templates__section-title">{{ t('templates.custom.title') }}</h2>
        <p class="templates__text">{{ t('templates.custom.text') }}</p>

        <TemplateCards
          v-if="workspaceTemplates.length"
          :templates="workspaceTemplates"
          :disabled="creating"
          @pick="createPage"
        />
        <p v-if="failed && workspaceTemplates.includes(failed)" class="templates__error" role="alert">
          {{ t('templates.createFailed', { title: failed.meta.title || t('common.untitled') }) }}
        </p>

        <!-- Outside the desktop app there's no folder to open. -->
        <button type="button" class="templates__button" :disabled="!isTauri()" @click="openFolder">
          {{ t('templates.custom.openFolder') }}
        </button>
        <p v-if="folderError" class="templates__error" role="alert">{{ folderError }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  /* ------------------------------------------------------------------------------------
  Layout: the same as the home page (Home.vue)
  ------------------------------------------------------------------------------------ */

  .templates {
    width: 100%;
    min-width: 0;

    /* Fill the pane when short, and let .main-content (PageWithSidebar.vue) scroll
       when long. */
    min-height: 100%;
    flex-shrink: 0;

    padding: 50px var(--page-gutter) 80px;

    background: var(--app-page-background);
    color: var(--app-text-color);
  }

  .templates__inner {
    max-width: 760px;
    margin: 0 auto;
    padding-top: 24px;
    display: flex;
    flex-direction: column;
    gap: 48px;
  }

  .templates__title {
    margin: 0;
    font-size: var(--font-size-3xl);
    font-weight: 700;
    color: var(--app-text-color);
  }

  /* ------------------------------------------------------------------------------------
  Sections: a title with a divider line below it, and the section's content
  ------------------------------------------------------------------------------------ */

  .templates__section {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .templates__section-title {
    margin: 0;
    padding-bottom: 12px;
    border-bottom: var(--page-section-divider-border);
    font-size: var(--font-size-2xl);
    font-weight: 700;
    color: var(--app-text-color);
  }

  .templates__text {
    margin: 0;
    font-size: var(--font-size-lg);
    line-height: 1.6;
    color: var(--app-hint-text-color);
  }

  .templates__error {
    margin: 0;
    color: var(--input-error-text-color);
  }

  /* ------------------------------------------------------------------------------------
  "Open templates folder": looks like "Open themes folder" in Settings (Settings.vue)
  ------------------------------------------------------------------------------------ */

  .templates__button {
    align-self: flex-start;
    margin-top: 12px;
    position: relative; /* anchors the hover bridge below */
    padding: 10px;
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--settings-theme-button-background);
    color: var(--settings-theme-button-text-color);
    font-size: var(--font-size-md);
    cursor: pointer;

    transition-property: color, box-shadow, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .templates__button:hover:enabled {
    color: var(--settings-theme-button-text-color-hover);
    box-shadow: var(--settings-theme-button-shadow-hover);
    transform: translateY(calc(-1 * var(--settings-theme-button-offset-hover)));
  }

  /* Fills the gap the lift opens under the button, so a cursor on its bottom edge
     doesn't fall off it and make the hover flicker. */
  .templates__button:hover:enabled::after {
    content: '';
    position: absolute;
    inset: 100% 0 -2px;
  }

  .templates__button:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
