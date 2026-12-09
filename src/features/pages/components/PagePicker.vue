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
import { useFilesStore } from '@/features/pages/stores/useFileStore'
import { useRecentsStore } from '@/features/pages/stores/useRecentsStore'
import type { PageNode, PageType } from '@/features/pages/model/types'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  // A page that can't be picked, such as the one a link would be on. Pages under it can.
  excludeUuid?: string | null
  // Which kinds of page to list, or every kind.
  types?: readonly PageType[]
  placeholder?: string
  // Before searching, list the recently opened pages (if there are any) instead of
  // the first pages in the tree.
  recentFirst?: boolean
  // The most results a search shows.
  searchLimit?: number
}>(), {
  excludeUuid: null,
  types: undefined,
  recentFirst: false,
  searchLimit: 30,
})

const emit = defineEmits<{
  choose: [page: { uuid: string, type: PageType }]
}>()

// How many pages to show before searching (the cap on search results is the
// searchLimit prop). So a large workspace doesn't render its entire tree into the
// popover.
const INITIAL_LIMIT = 5

const searchInput = ref<HTMLInputElement | null>(null)
const query = ref('')

const filesStore = useFilesStore()
const recentsStore = useRecentsStore()

interface FlatPage {
  uuid: string
  type: PageType
  title: string
  icon?: string
  path: string[] // ancestor titles, root-first
}

// Flatten the page tree into a searchable list, carrying each page's ancestor titles
// as a breadcrumb so duplicate names ("Untitled") can be told apart. A page left out
// still counts as an ancestor of what's under it.
const flatPages = computed<FlatPage[]>(() => {
  const out: FlatPage[] = []
  const walk = (nodes: PageNode[], path: string[]) => {
    for (const node of nodes) {
      const title = node.title || t('common.untitled')
      const listed = node.uuid !== props.excludeUuid && (!props.types || props.types.includes(node.type))
      if (listed) out.push({ uuid: node.uuid, type: node.type, title, icon: node.icon, path })
      if (node.children?.length) walk(node.children, [...path, title])
    }
  }
  walk(filesStore.pages, [])
  return out
})

// The recently opened pages, most recent first, looked up in flatPages so they keep
// their breadcrumb and skip any page this picker leaves out (or that no longer exists).
const recentPages = computed<FlatPage[]>(() => {
  const byUuid = new Map(flatPages.value.map((p) => [p.uuid, p]))
  return recentsStore.recents
    .map((uuid) => byUuid.get(uuid))
    .filter((p): p is FlatPage => p !== undefined)
    .slice(0, INITIAL_LIMIT)
})

// Before searching, show only a few pages (the recent ones when asked for and there
// are any, else the first in the tree); while searching, cap the results. So the
// popover never renders the whole tree.
const results = computed<FlatPage[]>(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) {
    if (props.recentFirst && recentPages.value.length) return recentPages.value
    return flatPages.value.slice(0, INITIAL_LIMIT)
  }
  return flatPages.value
    .filter((p) => p.title.toLowerCase().includes(q) || p.path.some((s) => s.toLowerCase().includes(q)))
    .slice(0, props.searchLimit)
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
.page-picker {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: 360px;
  max-width: 100%;
  max-height: 100%;

  background: var(--popover-background);
  border: var(--popover-border);
  border-radius: var(--popover-radius);
  padding: 8px;

  color: var(--popover-text-color);
  font-size: var(--font-size-md);
}

.page-picker__top {
  flex: none;
  display: flex;
  margin-bottom: 10px;
  padding: 0 2px;
}

.page-picker__search {
  flex: 1;
  padding: 10px 15px;
  background: var(--picker-search-background);
  border: 1px solid var(--picker-search-border-color);
  border-radius: var(--radius-md);
  color: var(--picker-search-text-color);
  font-size: var(--font-size-md);
  outline: none;
}

.page-picker__body {
  flex: 0 1 auto;
  min-height: 0;
  max-height: 288px;
  overflow-y: auto;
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
}
/* The highlighted row follows both the arrow keys and the pointer. */
.page-picker__row.is-active { background: var(--picker-item-background-hover); }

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

/* Scrollbar (matches the slash-menu / emoji-picker treatment) */
.page-picker__body::-webkit-scrollbar { width: 8px; }
.page-picker__body::-webkit-scrollbar-track { background: transparent; }
.page-picker__body::-webkit-scrollbar-thumb { background: var(--picker-scrollbar-thumb-background); border-radius: var(--radius-xs); }
</style>
