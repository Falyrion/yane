<script setup lang="ts">
  import { computed } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useFilesStore } from '@/features/pages/stores/useFileStore';
  import { useRecentsStore } from '@/features/pages/stores/useRecentsStore';
  import { useFileTreeContextMenu } from '@/features/pages/composables/useFileTreeContextMenu';
  import PageList from '@/features/pages/components/PageList.vue';
  import type { PageNode } from '@/features/pages/model/types';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  const filesStore = useFilesStore()
  const { recents } = storeToRefs(useRecentsStore())

  // Right-clicking a row opens the file tree's menu for its page.
  const menu = useFileTreeContextMenu()

  // The recent pages to show: resolve each remembered uuid to its live tree node
  // (title + icon), skip any that no longer exist, and cap at the last 15.
  const RECENTS_SHOWN = 15
  const recentPages = computed(() =>
    recents.value
      .map((uuid) => filesStore.findPage(uuid))
      .filter((node): node is PageNode => node !== null)
      .slice(0, RECENTS_SHOWN),
  )

  defineProps<{ sectionCollapsed: boolean }>()
  const emit = defineEmits<{ 'toggle-section': [] }>()
</script>

<template>
  <PageList
    :title="t('pages.recents.title')"
    :pages="recentPages"
    :section-collapsed="sectionCollapsed"
    @toggle-section="emit('toggle-section')"
    @row-contextmenu="menu.openAt"
  />
</template>
