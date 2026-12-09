<script setup lang="ts">
  // One theme in Settings: a small drawing of the app in that theme (title bar, sidebar,
  // the note page with "Aa" in its title font) and the theme's name. The drawing is
  // colored by the theme itself: its element carries data-theme-preview, under which
  // every token takes that theme's value (see themes/themePreviews.ts).
  defineProps<{
    name: string
    previewKey?: string
    active: boolean
    title?: string // shown on hover, e.g. a workspace theme's file name
  }>()

  const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <button
    type="button"
    class="theme-card"
    :class="{ 'is-active': active }"
    :aria-pressed="active"
    :title="title"
    @click="emit('select')"
  >
    <span class="theme-card__preview" :data-theme-preview="previewKey" aria-hidden="true">
      <span class="theme-card__titlebar"></span>
      <span class="theme-card__sidebar"></span>
      <span class="theme-card__page">
        <span class="theme-card__letters">Aa</span>
      </span>
    </span>
    <span class="theme-card__name">{{ name }}</span>
  </button>
</template>

<style scoped>
.theme-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 8px;
  border: 0;
  border-radius: var(--radius-xl);
  background: var(--settings-theme-card-background);
  color: var(--settings-theme-card-name-text-color);
  text-align: left;
  cursor: pointer;

  transition-property: color, box-shadow, transform;
  transition-duration: var(--card-transition-duration);
  transition-timing-function: var(--card-transition-timing-function);
}

.theme-card:hover {
  color: var(--settings-theme-card-name-text-color-hover);
  transform: translateY(calc(-1 * var(--settings-theme-card-offset-hover)));
}

/* The theme in use: a ring, so the card keeps its size. */
.theme-card.is-active {
  color: var(--settings-theme-card-name-text-color-selected);
  box-shadow: 0 0 0 2px var(--settings-theme-card-border-color-selected);
}

.theme-card:focus-visible {
  outline: 2px solid var(--focus-ring-color);
  outline-offset: 2px;
}

/* ------------------------------------------------------------------------------------
The drawing. Everything in it reads the previewed theme's tokens, laid out like the app:
the title bar across the top, the sidebar on the left, the note page with its rounded
corner (PageWithSidebar.vue).
------------------------------------------------------------------------------------ */

.theme-card__preview {
  display: grid;
  grid-template-columns: 30% 1fr;
  grid-template-rows: 10px 1fr;
  grid-template-areas:
    'titlebar titlebar'
    'sidebar page';
  height: 84px;
  overflow: hidden;
  border: 1px solid var(--settings-theme-card-preview-border-color);
  border-radius: var(--radius-lg);
  background: var(--app-background);
}

.theme-card__titlebar {
  grid-area: titlebar;
  background: var(--titlebar-background);
}

.theme-card__sidebar {
  grid-area: sidebar;
  background: var(--sidebar-background);
}

.theme-card__page {
  grid-area: page;
  padding: 10px 12px;
  border-top-left-radius: 10px;
  background: var(--note-page-background);
}

.theme-card__letters {
  font-family: var(--note-title-font-family);
  font-size: 24px;
  font-weight: var(--note-title-font-weight);
  line-height: 1;
  color: var(--note-title-text-color);
}

.theme-card__name {
  overflow: hidden;
  font-size: var(--font-size-md);
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
