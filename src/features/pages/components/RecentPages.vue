<script setup lang="ts">
  import { computed } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useFilesStore } from '@/features/pages/stores/useFileStore';
  import { useRecentsStore } from '@/features/pages/stores/useRecentsStore';
  import PageIcon from '@/features/pages/components/PageIcon.vue';
  import type { PageNode } from '@/features/pages/model/types';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  const filesStore = useFilesStore()
  const { recents } = storeToRefs(useRecentsStore())

  // The recent pages to show: resolve each remembered uuid to its live tree node
  // (title + icon), skip any that no longer exist, and cap at the last 15.
  const RECENTS_SHOWN = 15
  const recentPages = computed(() =>
    recents.value
      .map((uuid) => filesStore.findPage(uuid))
      .filter((node): node is PageNode => node !== null)
      .slice(0, RECENTS_SHOWN),
  )

  // Clicking the section title hides or shows the rows below it. The state is
  // owned by the parent (the Sidebar saves it in settings.json), so the title
  // only asks for the change.
  defineProps<{ sectionCollapsed: boolean }>()
  const emit = defineEmits<{ 'toggle-section': [] }>()
  function toggleSection() {
    emit('toggle-section')
  }
</script>

<template>
  <div v-if="recentPages.length">

    <!-- Section title: click to show or hide the rows. The chevron points down
         when expanded and right when collapsed, as in the file tree. -->
    <p
      class="recent-pages__title"
      role="button"
      tabindex="0"
      :aria-expanded="!sectionCollapsed"
      @click="toggleSection"
      @keydown.enter.prevent="toggleSection"
      @keydown.space.prevent="toggleSection"
    >
      {{ t('pages.recents.title') }}
      <svg v-if="!sectionCollapsed" class="recent-pages__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>
      <svg v-else class="recent-pages__chevron" xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></svg>
    </p>

    <!-- The last 15 opened pages (most-recent-first). Each opens its page; the
        glyph is the page's emoji icon or the default icon for its type. -->
    <template v-if="!sectionCollapsed">
      <RouterLink
        v-for="page in recentPages"
        :key="page.uuid"
        :to="`/edit-file/${page.uuid}`"
        class="recent-pages__row"
      >
        <i class="recent-pages__glyph">
          <PageIcon :type="page.type" :icon="page.icon" />
        </i>
        <span>{{ page.title || t('common.untitled') }}</span>
      </RouterLink>
    </template>

  </div>
</template>

<style scoped>
  * {
    box-sizing: border-box;
  }

  /* Matches .file-tree-header__title ("Workspace") so the section labels are
     consistent. The top margin equals the file-tree header's effective top gap
     (its 20px padding-top plus the ~5.5px from centring the title against the
     taller icon-button row), so "Recents" sits the same distance below the
     button above it as "Workspace" does below the entry above it. */
  .recent-pages__title {
    margin: 25px 0 2px;
    padding-left: 10px;
    color: var(--sidebar-section-label-text-color);
    font-size: var(--font-size-xs);
    font-weight: bold;
    /* Clickable: toggles the rows below. Flex lines the chevron up with the text. */
    display: flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
    user-select: none;
  }

  /* Section toggle chevron, in the title's own color. */
  .recent-pages__chevron {
    flex: none;
    width: 14px;
    height: 14px;
    fill: currentColor;
  }

  /* Shares the file-tree row geometry so the whole sidebar reads as one list
     (icon at 10px, label at 48px). */
  .recent-pages__row {
    display: flex;
    align-items: center;
    width: 100%;
    margin-top: 2px;
    padding: 8px 0;
    border: none;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--sidebar-item-text-color);
    font-size: var(--font-size-md);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    transition-property: background-color, color, transform;
    transition-duration: var(--transition-duration);
    transition-timing-function: var(--transition-timing-function);
  }

  .recent-pages__row:hover {
    background: var(--sidebar-item-background-hover);
    color: var(--sidebar-item-text-color-hover);
    transform: translateX(var(--sidebar-item-offset-hover));
  }

  .recent-pages__row > span {
    min-width: 0;
    padding-left: 10px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  /* Leading glyph: Holds either the page's emoji or the fallback doc SVG. An <i>
     (not a <span>) so it doesn't pick up the label styling above. */
  .recent-pages__glyph {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    margin-left: 10px;
    font-style: normal;
    font-size: var(--font-size-lg);   /* emoji size */
    line-height: 1;
  }

  .recent-pages__glyph svg {
    width: 18px;
    height: 18px;
    fill: var(--sidebar-item-icon-color);
    transition: fill var(--transition-duration) var(--transition-timing-function);
  }

  .recent-pages__row:hover .recent-pages__glyph svg {
    fill: var(--sidebar-item-icon-color-hover);
  }
</style>
