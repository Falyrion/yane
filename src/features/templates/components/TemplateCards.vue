<script setup lang="ts">
  import { useI18n } from 'vue-i18n';
  import { PageIcon } from '@/features/pages';
  import type { PageTemplate } from '../pageTemplate';

  // A grid of buttons, one per template.
  defineProps<{
    templates: PageTemplate[]
    disabled: boolean
  }>()

  const emit = defineEmits<{
    pick: [template: PageTemplate]
  }>()

  const { t } = useI18n()
</script>

<template>
  <div class="template-cards">
    <button
      v-for="template in templates"
      :key="template.id"
      type="button"
      class="template-card"
      :disabled="disabled"
      @click="emit('pick', template)"
    >
      <!-- The template's icon, on a dot grid for a canvas. -->
      <span
        class="template-card__preview"
        :class="{ 'template-card__preview--canvas': template.meta.type === 'whiteboard' }"
        aria-hidden="true"
      >
        <i class="template-card__glyph">
          <PageIcon :type="template.meta.type" :icon="template.meta.icon" />
        </i>
      </span>

      <span class="template-card__name">{{ template.meta.title || t('common.untitled') }}</span>
    </button>
  </div>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  /* ------------------------------------------------------------------------------------
  Cards: look like the home page's recent pages
  ------------------------------------------------------------------------------------ */

  .template-cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(136px, 1fr));
    gap: 12px;
    margin-top: 12px;
  }

  .template-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 0;
    overflow: hidden;

    border: none;
    border-radius: var(--card-radius);
    background: var(--card-background);

    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .template-card:hover:enabled {
    background: var(--card-background-hover);
    transform: translateY(calc(-1 * var(--card-offset-hover)));
  }

  .template-card:focus-visible {
    outline: 2px solid var(--focus-ring-color);
    outline-offset: 2px;
  }

  .template-card:disabled {
    cursor: default;
  }

  .template-card__preview {
    width: 100%;
    height: 96px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--home-card-preview-background);
  }

  /* Dot grid like an empty board. */
  .template-card__preview--canvas {
    background-color: var(--home-card-preview-canvas-background);
    background-image: radial-gradient(var(--home-card-preview-canvas-dot-color) 1px, transparent 1px);
    background-size: 14px 14px;
  }

  /* The template's emoji, or its type's icon when it has none. */
  .template-card__glyph {
    display: flex;
    font-style: normal;
    font-size: var(--font-size-3xl);
    line-height: 1;
    color: var(--home-card-glyph-color);
  }

  .template-card__glyph :deep(svg) {
    width: 32px;
    height: 32px;
  }

  .template-card__name {
    width: 100%;
    padding: 12px 14px 14px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--font-size-md);
    font-weight: 700;
    color: var(--card-title-text-color);
  }
</style>
