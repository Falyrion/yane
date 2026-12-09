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
  // (title + icon), skip any that no longer exist, and cap at the last 5.
  const RECENTS_SHOWN = 5
  const recentPages = computed(() =>
    recents.value
      .map((uuid) => filesStore.findPage(uuid))
      .filter((node): node is PageNode => node !== null)
      .slice(0, RECENTS_SHOWN),
  )
</script>

<template>
  <div v-if="recentPages.length">

    <!-- Section title -->
    <p class="recent-pages__title">
      {{ t('pages.recents.title') }}
    </p>

    <!-- The last 5 opened pages (most-recent-first). Each opens its page; the
        glyph is the page's emoji icon or the default icon for its type. -->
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
