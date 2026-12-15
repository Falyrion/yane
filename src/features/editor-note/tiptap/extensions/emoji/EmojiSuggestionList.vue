<script setup lang="ts">
// -----------------------------------------------------------------------
// EmojiSuggestionList
//
// The main logic for this menu sits in "../extensions/emoji".
//
// The popup UI for the ":" emoji menu. Receives the filtered `items` and a
// `command` callback from the suggestion plugin. Keyboard navigation is exposed
// via defineExpose so the plugin's onKeyDown can drive it.
//
// NOTE: must render a single root element -> VueRenderer treats the root as the
// element it mounts and positions.
// -----------------------------------------------------------------------

import { ref, watch, nextTick } from 'vue'
import type { EmojiItem } from '@/features/editor-note/tiptap/extensions/emoji/suggestion'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps<{
  items: EmojiItem[]
  command: (item: EmojiItem) => void
}>()

const selectedIndex = ref(0)
const listEl = ref<HTMLElement | null>(null)

// Reset the highlight to the top whenever the filtered list changes.
watch(
  () => props.items,
  () => {
    selectedIndex.value = 0
  },
)

// Keep the highlighted row in view as arrow-key navigation moves past the
// visible window (the list scrolls when there are many matches).
watch(selectedIndex, async () => {
  await nextTick()
  const el = listEl.value?.children[selectedIndex.value] as HTMLElement | undefined
  el?.scrollIntoView({ block: 'nearest' })
})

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
  <div ref="listEl" class="emoji-suggestion">
    <template v-if="items.length">
      <button
        v-for="(item, index) in items"
        :key="item.name"
        type="button"
        class="emoji-suggestion__item"
        :class="{ 'is-selected': index === selectedIndex }"
        @click="selectItem(index)"
        @mouseenter="selectedIndex = index"
      >
        <span class="emoji-suggestion__icon">
          <img
            v-if="!item.emoji && item.fallbackImage"
            :src="item.fallbackImage"
            :alt="item.name"
            class="emoji-suggestion__img"
          />
          <template v-else>{{ item.emoji }}</template>
        </span>
        <span class="emoji-suggestion__label">:{{ item.name }}:</span>
      </button>
    </template>
    <div v-else class="emoji-suggestion__empty">{{ t('editorNote.emojiSuggestion.empty') }}</div>
  </div>
</template>

<style scoped>
/* Styled to match the bubble menu / slash-command menu: a vertical list of
   emoji + shortcode rows sharing the global --menu-* theme tokens (each
   with a fallback so it looks right under a theme that doesn't define them). */
.emoji-suggestion {
  /* Cap the height so a long list scrolls instead of running off-screen; the
     panel's padding above and below is added (border-box folds it into the cap).
     Less where there is less room (see menuPlacement.ts). */
  --_emoji-visible-items: 8;
  max-height: min(calc(var(--_emoji-visible-items) * var(--menu-item-height) + 2 * var(--menu-padding)), var(--menu-room, 100vh));

  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-width: 320px;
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
.emoji-suggestion::-webkit-scrollbar {
  width: 8px;
}

.emoji-suggestion::-webkit-scrollbar-track {
  margin: var(--menu-radius) 0;
  background: transparent;
}

.emoji-suggestion::-webkit-scrollbar-thumb {
  background: var(--menu-scrollbar-thumb-background);
  border-radius: var(--radius-xs);
}

/* One row: emoji glyph + shortcode. */
.emoji-suggestion__item {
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
.emoji-suggestion__item.is-selected {
  background: var(--menu-item-background-hover);
  color: var(--menu-item-text-color-hover);
  box-shadow: var(--menu-item-shadow-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

/* The emoji glyph (or fallback image) before each shortcode. */
.emoji-suggestion__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 20px;
  font-size: var(--font-size-xl);
  line-height: 1;
}

.emoji-suggestion__img {
  width: 18px;
  height: 18px;
}

.emoji-suggestion__empty {
  padding: 10px;
  color: var(--menu-text-color);
  font-size: var(--font-size-md);
  text-align: center;
}
</style>
