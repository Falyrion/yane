<script setup lang="ts">
  import { computed } from 'vue';
  import { storeToRefs } from 'pinia';
  import { useFilesStore } from '@/features/pages/stores/useFilesStore';
  import { useFavouritesStore } from '@/features/pages/stores/useFavouritesStore';
  import PageList from '@/features/pages/components/PageList.vue';
  import type { PageNode } from '@/features/pages/model/types';
  import { useI18n } from 'vue-i18n';

  const { t } = useI18n();

  const filesStore = useFilesStore()
  const { favourites } = storeToRefs(useFavouritesStore())

  // Every favourite that is in the page tree, in the order they were added.
  const favouritePages = computed(() =>
    favourites.value
      .map((uuid) => filesStore.findPage(uuid))
      .filter((node): node is PageNode => node !== null),
  )

  defineProps<{ sectionCollapsed: boolean }>()
  const emit = defineEmits<{ 'toggle-section': [] }>()
</script>

<template>
  <PageList
    :title="t('pages.favourites.title')"
    list="favourites"
    :pages="favouritePages"
    :section-collapsed="sectionCollapsed"
    @toggle-section="emit('toggle-section')"
  />
</template>
