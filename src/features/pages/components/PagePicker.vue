<script setup lang="ts">
// -----------------------------------------------------------------------
// PagePicker
//
// A search box over every page in the tree (read from the files store), each row
// showing the page's icon + title and a breadcrumb of its ancestors to tell
// duplicate names apart. Where it appears and what a picked page does are up to
// whoever shows it, which is why this knows nothing about editors or boards.
// -----------------------------------------------------------------------

import { computed, nextTick, onMounted, ref, watch } from 'vue'
import PageIcon from '@/features/pages/components/PageIcon.vue'
import { useFilesStore } from '@/features/pages/stores/useFilesStore'
import { flattenPages, type FlatPage } from '@/features/pages/model/pageList'
import type { PageType } from '@/features/pages/model/types'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  // A page that can't be picked, such as the one a link would be on. Pages under it can.
  excludeUuid?: string | null
  // Which kinds of page to list, or every kind.
  types?: readonly PageType[]
  placeholder?: string
}>(), {
  excludeUuid: null,
  types: undefined,
})

const emit = defineEmits<{
  choose: [page: { uuid: string, type: PageType }]
}>()

// How many pages to show before searching and while searching, so a large workspace
// doesn't render its entire tree into the popover.
const INITIAL_LIMIT = 5
const SEARCH_LIMIT = 30

const searchInput = ref<HTMLInputElement | null>(null)
const query = ref('')

const filesStore = useFilesStore()

// The pages to pick from. A page left out still counts as an ancestor of what's under it.
const flatPages = computed<FlatPage[]>(() =>
  flattenPages(filesStore.pages, t('common.untitled'))
    .filter((p) => p.uuid !== props.excludeUuid && (!props.types || props.types.includes(p.type))),
)

const results = computed<FlatPage[]>(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return flatPages.value.slice(0, INITIAL_LIMIT)
  return flatPages.value
    .filter((p) => p.title.toLowerCase().includes(q) || p.path.some((s) => s.toLowerCase().includes(q)))
    .slice(0, SEARCH_LIMIT)
})

// -----------------------------------------------------------------------
// Keyboard: ArrowUp/ArrowDown move the highlight through the results (wrapping
// round), Enter picks the highlighted page. The pointer moves the highlight too, so
// there's only ever one highlighted row.
// -----------------------------------------------------------------------

const activeIndex = ref(0)
const bodyEl = ref<HTMLElement | null>(null)

// A new search starts again from the top result.
watch(results, () => {
  activeIndex.value = 0
})

function choose(p: FlatPage) {
  emit('choose', { uuid: p.uuid, type: p.type })
}

function move(step: number) {
  const count = results.value.length
  if (!count) return
  activeIndex.value = (activeIndex.value + step + count) % count
  // Rows are looked up in the DOM: a v-for ref array isn't guaranteed to be in order.
  nextTick(() => bodyEl.value?.querySelectorAll('.page-picker__row')[activeIndex.value]?.scrollIntoView({ block: 'nearest' }))
}

function onSearchKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const p = results.value[activeIndex.value]
    if (p) choose(p)
  }
}

// After the tick, so it lands after a host's own refocus settles.
onMounted(() => nextTick(() => searchInput.value?.focus()))
</script>

<template>
  <div class="page-picker">
    <div class="page-picker__top">
      <input
        ref="searchInput"
        v-model="query"
        type="text"
        class="page-picker__search"
        :placeholder="placeholder ?? t('pages.picker.placeholder')"
        autocomplete="off"
        spellcheck="false"
        @keydown="onSearchKeydown"
      />
    </div>

    <div ref="bodyEl" class="page-picker__body">
      <p v-if="!results.length" class="page-picker__status">{{ t('pages.picker.noResults') }}</p>

      <button
        v-for="(p, i) in results"
        :key="p.uuid"
        type="button"
        class="page-picker__row"
        :class="{ 'is-active': i === activeIndex }"
        tabindex="-1"
        @mousemove="activeIndex = i"
        @click="choose(p)"
      >
        <span class="page-picker__icon">
          <PageIcon :type="p.type" :icon="p.icon" />
        </span>
        <span class="page-picker__text">
          <span class="page-picker__title">{{ p.title }}</span>
          <span v-if="p.path.length" class="page-picker__path">{{ p.path.join(' › ') }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Styled like the search dialog's list (SearchPagesList). */
.page-picker {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 360px;
  max-width: 100%;
  max-height: 100%;

  background: var(--popover-background);
  border-radius: var(--menu-radius);
  box-shadow: var(--menu-shadow);
  padding: var(--menu-padding);

  color: var(--popover-text-color);
  font-size: var(--font-size-md);
}

.page-picker__top {
  flex: none;
  display: flex;
  margin-bottom: 10px;
}

.page-picker__search {
  flex: 1;
  min-width: 0;
  padding: 10px;
  background: var(--picker-search-background);
  border: 0;
  border-radius: var(--radius-md);
  color: var(--picker-search-text-color);
  font-size: var(--font-size-md);
  outline: none;
}

.page-picker__body {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 288px;
  overflow: hidden auto;
  /* Room for the highlighted row to slide into, without changing how wide the rows are. */
  margin-right: -4px;
  padding-right: 4px;
}

.page-picker__status {
  margin: 0;
  padding: 16px 4px;
  color: var(--picker-status-text-color);
  text-align: center;
}

.page-picker__row {
  display: flex;
  align-items: center;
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
.page-picker__row.is-active {
  background: var(--picker-item-background-hover);
  transform: translateX(var(--menu-item-offset-hover));
}

.page-picker__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: var(--font-size-lg);
  line-height: 1;
}
.page-picker__icon svg {
  width: 18px;
  height: 18px;
  fill: var(--picker-item-icon-color);
}

.page-picker__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.page-picker__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.page-picker__path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--picker-item-secondary-text-color);
  font-size: var(--font-size-xs);
}

/* Scrollbar, as in the sidebar. */
.page-picker__body::-webkit-scrollbar { width: 8px; }
.page-picker__body::-webkit-scrollbar-track { background: transparent; }
.page-picker__body::-webkit-scrollbar-thumb {
  background: var(--scrollbar-thumb-background);
  border-radius: var(--radius-sm);
  /* Transparent border shrinks the visible thumb. */
  border: 2px solid transparent;
  background-clip: content-box;
}
.page-picker__body::-webkit-scrollbar-thumb:hover {
  background: var(--scrollbar-thumb-background-hover);
  background-clip: content-box;
}
</style>
