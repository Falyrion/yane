<script setup lang="ts">
// -----------------------------------------------------------------------
// SlashCommandList
//
// The main logic for this menu sits in "../extensions/slash-command".
//
// The popup UI for the slash-command menu. Receives the filtered `items` and
// a `command` callback from the suggestion plugin. Keyboard navigation is
// exposed via defineExpose so the plugin's onKeyDown can drive it.
//
// NOTE: must render a single root element -> VueRenderer treats the root as the
// element it mounts and positions.
// -----------------------------------------------------------------------

import { ref, watch } from 'vue'
import type { SlashCommandItem } from './suggestion'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  items: SlashCommandItem[]
  command: (item: SlashCommandItem) => void
}>()

const selectedIndex = ref(0)

// Reset the highlight to the top whenever the filtered list changes.
watch(
  () => props.items,
  () => {
    selectedIndex.value = 0
  },
)

function selectItem(index: number) {
  const item = props.items[index]
  if (item) props.command(item)
}

function onKeyDown({ event }: { event: KeyboardEvent }): boolean {
  if (!props.items.length) return false

  if (event.key === 'ArrowUp') {
    selectedIndex.value = (selectedIndex.value + props.items.length - 1) % props.items.length
    return true
  }
  if (event.key === 'ArrowDown') {
    selectedIndex.value = (selectedIndex.value + 1) % props.items.length
    return true
  }
  if (event.key === 'Enter') {
    selectItem(selectedIndex.value)
    return true
  }
  return false
}

defineExpose({ onKeyDown })
</script>

<template>
  <div class="slash-command">

    <!-- <button 
      type="button" 
      class="slash-command__item" 
      :class="{ 'is-selected': index === selectedIndex }"
      @click="selectItem(index)"
      @mouseenter="selectedIndex = index"
    >
      <span class="slash-command__icon">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor">
          <path d="M200-280v-400h80v160h160v-160h80v400h-80v-160H280v160h-80Zm480 0v-320h-80v-80h160v400h-80Z" />
        </svg>
      </span>
      <span class="slash-command__title">Heading 1</span>
    </button> -->

    <template v-if="items.length">
      <template v-for="(item, index) in items" :key="item.title">

        <!-- A new section starts: a divider (not at the top) plus its title.
             Driven by the filtered list, so a search only shows the titles of
             sections that still have matches. Headers aren't items, so they are
             skipped by keyboard navigation. -->
        <template v-if="index === 0 || item.section !== items[index - 1]?.section">
          <div v-if="index > 0" class="slash-command__divider"></div>
          <div class="slash-command__section">{{ t(item.section) }}</div>
        </template>

        <button
          type="button"
          class="slash-command__item"
          :class="{ 'is-selected': index === selectedIndex }"
          @click="selectItem(index)"
          @mouseenter="selectedIndex = index"
        >
          <span class="slash-command__icon">
            <svg xmlns="http://www.w3.org/2000/svg" :viewBox="item.iconViewBox ?? '0 -960 960 960'" fill="currentColor">
              <path :d="item.icon" />
            </svg>
          </span>
          <span class="slash-command__title">{{ t(item.title) }}</span>
        </button>

      </template>
    </template>
    <div v-else class="slash-command__empty">{{ t('editorNote.slashCommand.noResults') }}</div>
  </div>
</template>

<style scoped>
/* Styled to match the bubble menu: a vertical list of
   icon + label rows sharing the global --menu-* theme tokens (each with a
   fallback so it looks right even under a theme that doesn't define them). */
.slash-command {
  /* Cap the height so a long list scrolls instead of running off-screen; the
     panel's padding above and below is added (border-box folds it into the cap).
     Less where there is less room (see menuPlacement.ts). */
  --_slash-visible-items: 8;
  max-height: min(calc(var(--_slash-visible-items) * var(--menu-item-height) + 2 * var(--menu-padding)), var(--menu-room, 100vh));

  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-width: 320px;  /* Default menu width + scrollbar width */
  overflow-y: auto;
  padding: var(--menu-padding);
  border-radius: var(--menu-radius);
  background: var(--menu-background);
  box-shadow: var(--menu-shadow);
  font-size: var(--font-size-md);
  /* Sit above editor content; the plugin controls left/top positioning. */
  z-index: 50;
}

/* Thin, theme-matched scrollbar. The track is inset top/bottom so the bar clears
   the rounded corners instead of being clipped by them. */
.slash-command::-webkit-scrollbar {
  width: 8px;
}

.slash-command::-webkit-scrollbar-track {
  margin: var(--menu-radius) 0;
  background: transparent;
}

.slash-command::-webkit-scrollbar-thumb {
  background: var(--menu-scrollbar-thumb-background);
  border-radius: var(--radius-xs);
}

/* One row: icon + title. */
.slash-command__item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  /* The menu is a flex column that scrolls when the list is long; without this
     flexbox would shrink the rows to fit the max-height instead of scrolling. */
  flex-shrink: 0;
  padding: var(--menu-item-padding);
  min-height: var(--menu-item-height);
  box-sizing: border-box;
  border: 0;
  border-radius: var(--menu-item-radius);
  background: transparent;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  font-weight: var(--menu-item-font-weight);
  text-align: left;
  cursor: pointer;
  user-select: none;

  /* Ease the highlight in/out instead of snapping instantly. */
  transition-property: background-color, color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}

/* The highlighted row (keyboard nav or hover, mouseenter syncs selectedIndex). */
.slash-command__item.is-selected {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

/* Icon shown before each label. */
.slash-command__icon {
  display: inline-flex;
  flex: none;
  color: var(--menu-icon-color);
}

.slash-command__icon svg {
  width: 18px;
  height: 18px;
}

.slash-command__item.is-selected .slash-command__icon {
  color: inherit;  /* match the highlighted row's text color */
}

/* Separator between sections. The 5px vertical margin insets it from the rows
   above/below; the 4px side margin keeps it just inside the row edges. */
.slash-command__divider {
  height: 1px;
  flex: none;
  margin-top: 15px;
  margin-bottom: 5px;
  margin-right: 5px;
  margin-left: 5px;
  background: var(--menu-separator-color);
  opacity: 0.35;
}

/* Section title above each group of items. Not selectable or clickable. */
.slash-command__section {
  flex: none;
  padding: 6px 10px 10px;
  color: var(--menu-section-label-text-color);
  font-size: var(--font-size-2xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  user-select: none;
}

.slash-command__empty {
  padding: 10px;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  text-align: center;
}
</style>
