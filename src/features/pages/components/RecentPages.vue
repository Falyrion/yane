<script setup lang="ts">
  import { computed } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useFilesStore } from '@/features/pages/stores/useFilesStore';
  import { useRecentsStore } from '@/features/pages/stores/useRecentsStore';
  import PageList from '@/features/pages/components/PageList.vue';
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

  defineProps<{ sectionCollapsed: boolean }>()
  const emit = defineEmits<{ 'toggle-section': [] }>()
</script>

<template>
  <PageList
    :title="t('pages.recents.title')"
    list="recents"
    :pages="recentPages"
    :section-collapsed="sectionCollapsed"
    @toggle-section="emit('toggle-section')"
  />
</template>
