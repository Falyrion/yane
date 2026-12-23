<script setup lang="ts">
// -----------------------------------------------------------------------
// SearchPagesList
//
// The search field and results of the "Search pages" dialog. Each result shows the page's
// icon and title, a part of its content with the words found, and the pages it is in.
// Before typing it lists the recently opened pages. PagePicker is its smaller sibling for
// picking a page by title, such as one to link to.
// -----------------------------------------------------------------------

import { nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PageIcon from '@/features/pages/components/PageIcon.vue'
import { useSearchResults } from '@/features/pages/composables/useSearchResults'
import type { SearchResult } from '@/features/pages/model/searchResults'

const { t } = useI18n()

// `lookFor` is what to show in the page: what was typed, or null to open it as usual.
const emit = defineEmits<{ choose: [uuid: string, lookFor: string | null] }>()

const { query, typed, results, upToDate, search } = useSearchResults()

const searchInput = ref<HTMLInputElement | null>(null)
const bodyEl = ref<HTMLElement | null>(null)

// -----------------------------------------------------------------------
// Keyboard: ArrowUp/ArrowDown move the highlight through the results (wrapping round),
// Enter opens the highlighted page. The pointer moves the highlight too, so there's only
// ever one highlighted row.
// -----------------------------------------------------------------------

const activeIndex = ref(0)

function choose(result: SearchResult) {
  emit('choose', result.uuid, typed.value && !result.inTitle ? typed.value : null)
}

// Typing starts again from the top result. When the index's results join the list, the
// highlight stays on its page.
watch(typed, () => {
  activeIndex.value = 0
})
watch(results, (next, previous) => {
  if (activeIndex.value === 0) return
  const uuid = previous[activeIndex.value]?.uuid
  activeIndex.value = Math.max(0, next.findIndex((result) => result.uuid === uuid))
})

function move(step: number) {
  const count = results.value.length
  if (!count) return
  activeIndex.value = (activeIndex.value + step + count) % count
  // Rows are looked up in the DOM: a v-for ref array isn't guaranteed to be in order.
  nextTick(() => bodyEl.value?.querySelectorAll('.search-list__row')[activeIndex.value]?.scrollIntoView({ block: 'nearest' }))
}

async function chooseActive() {
  // Enter right after typing: the top result may still be one for what was typed before.
  if (!upToDate.value && activeIndex.value === 0) await search()
  const result = results.value[activeIndex.value]
  if (result) choose(result)
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    void chooseActive()
  }
}

onMounted(() => nextTick(() => searchInput.value?.focus()))
</script>

<template>
  <div class="search-list">
    <input
      ref="searchInput"
      v-model="query"
      type="text"
      class="search-list__input"
      :placeholder="t('pages.search.placeholder')"
      :aria-label="t('pages.search.label')"
      autocomplete="off"
      spellcheck="false"
      @keydown="onKeydown"
    />

    <div ref="bodyEl" class="search-list__body">
      <p v-if="!results.length && upToDate" class="search-list__status">{{ t('pages.picker.noResults') }}</p>

      <button
        v-for="(result, i) in results"
        :key="result.uuid"
        type="button"
        class="search-list__row"
        :class="{ 'is-active': i === activeIndex }"
        tabindex="-1"
        @mousemove="activeIndex = i"
        @click="choose(result)"
      >
        <span class="search-list__icon">
          <PageIcon :type="result.type" :icon="result.icon" />
        </span>
        <span class="search-list__text">
          <span class="search-list__title">
            <component :is="part.hit ? 'mark' : 'span'" v-for="(part, p) in result.title" :key="p">{{ part.text }}</component>
          </span>
          <span v-if="result.snippet.length" class="search-list__snippet">
            <component :is="part.hit ? 'mark' : 'span'" v-for="(part, p) in result.snippet" :key="p">{{ part.text }}</component>
          </span>
          <span v-if="result.path.length" class="search-list__path">{{ result.path.join(' › ') }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.search-list {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: var(--menu-padding);
  background: var(--popover-background);
  border-radius: var(--menu-radius);
  color: var(--popover-text-color);
  font-size: var(--font-size-md);
}

.search-list__input {
  flex: none;
  margin: 0 0 10px;
  padding: 10px;
  background: var(--picker-search-background);
  border: 0;
  border-radius: var(--radius-md);
  color: var(--picker-search-text-color);
  font-size: var(--font-size-md);
  outline: none;
}

.search-list__body {
  flex: 0 1 auto;
  min-height: 0;
  max-height: min(480px, 60vh);
  overflow: hidden auto;
  /* Room for the highlighted row to slide into, without changing how wide the rows are. */
  margin-right: -4px;
  padding-right: 4px;
}

.search-list__status {
  margin: 0;
  padding: 16px 4px;
  color: var(--picker-status-text-color);
  text-align: center;
}

.search-list__row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--radius-md);
  background: none;
  color: var(--popover-text-color);
  font-family: inherit;
  font-size: var(--font-size-md);
  text-align: left;
  cursor: pointer;

  /* Ease the highlight in and out, as in the menus. */
  transition-property: background-color, transform;
  transition-duration: var(--menu-item-transition-duration);
  transition-timing-function: var(--menu-item-transition-timing-function);
}
/* The highlighted row follows both the arrow keys and the pointer. */
.search-list__row.is-active {
  background: var(--picker-item-background-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.search-list__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: var(--font-size-lg);
  line-height: 1;
}
.search-list__icon svg {
  width: 18px;
  height: 18px;
  fill: var(--picker-item-icon-color);
}

.search-list__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.search-list__title,
.search-list__path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-list__snippet {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--picker-item-secondary-text-color);
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}

.search-list__path {
  color: var(--picker-item-secondary-text-color);
  font-size: var(--font-size-xs);
}

/* The words found. */
.search-list mark {
  background: none;
  color: var(--popover-text-color);
  font-weight: 700;
}

.search-list__body::-webkit-scrollbar { width: 8px; }
.search-list__body::-webkit-scrollbar-track { background: transparent; }
/* As in the sidebar. */
.search-list__body::-webkit-scrollbar-thumb {
  background: var(--scrollbar-thumb-background);
  border-radius: var(--radius-sm);
  /* Transparent border shrinks the visible thumb. */
  border: 2px solid transparent;
  background-clip: content-box;
}
.search-list__body::-webkit-scrollbar-thumb:hover {
  background: var(--scrollbar-thumb-background-hover);
  background-clip: content-box;
}
</style>
